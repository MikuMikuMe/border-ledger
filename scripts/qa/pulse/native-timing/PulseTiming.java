package com.lofuyu.borderledger.probe.test;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.Intent;
import android.graphics.Point;
import android.graphics.Rect;
import android.os.*;
import android.view.*;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Function;
import java.util.regex.Pattern;
import static com.lofuyu.borderledger.probe.test.Observation.now;

public final class PulseTiming extends Instrumentation {
    private Bundle args;
    Activity activity;
    private Surface current;
    private View mainRoot;
    private final FrameCollector frames=new FrameCollector();
    private Observation action;
    private int width,height;
    private long lastMainDraw;
    long setupDown;

    @Override public void onCreate(Bundle options){
        super.onCreate(options);
        args=options;
        start();
    }

    private void launch(){
        if(!Surface.PACKAGE.equals(getTargetContext().getPackageName()))throw new IllegalStateException("Unexpected probe");
        if(Build.VERSION.SDK_INT!=36 || !Build.MODEL.toLowerCase().contains("sdk"))throw new IllegalStateException("Expected API 36 emulator");
        emit("pid",String.valueOf(android.os.Process.myPid()));
        Intent intent=new Intent().setClassName(Surface.PACKAGE,"com.lofuyu.borderledger.react.ReactNativeActivity")
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        long before=now();
        activity=startActivitySync(intent);
        Window window=activity.getWindow();
        runOnMainSync(()->{mainRoot=window.getDecorView();frames.attach(window);});
        Pattern seed=Pattern.compile(Pattern.quote(args.getString("chooser")),Pattern.CASE_INSENSITIVE);
        await(s->s.lookup(seed),45000);
        width=current.root.getWidth();
        height=current.root.getHeight();
        emit("cold",""+(now()-before));
        emit("chooser",current.labels());
        tap(seed);
    }

    @Override public void onStart(){
        Bundle result=new Bundle();
        try{
            launch();
            try{new Scenarios(this,args).run();}
            finally{drainCallbacks();}
            result.putString("timing","complete");
            finish(-1,result);
        }catch(Throwable error){
            result.putString("failure",error.toString());
            if(current!=null)emit("failed",current.labels());
            finish(1,result);
        }
    }

    private void drainCallbacks() throws InterruptedException {
        long delivered=frames.drain(lastMainDraw);
        frames.flush(lines->emit("frames",lines));
        emit("drain","expected="+lastMainDraw+" delivered="+delivered);
    }

    void emit(String type,String text){
        Bundle record=new Bundle();
        record.putString("px_"+type,text);
        sendStatus(0,record);
    }

    void inspect(String stage){emit(stage,current.labels());}
    String currentQuery(){return current==null?null:current.query();}

    private void update(){
        View root=Surface.activeRoot();
        current=root==null?null:new Surface(root,"");
    }

    String await(Function<Surface,String> test,long timeoutMs){
        long deadline=SystemClock.uptimeMillis()+timeoutMs;
        do{
            runOnMainSync(this::update);
            if(current!=null){
                String value=test.apply(current);
                if(value!=null)return value;
            }
            SystemClock.sleep(16);
        }while(SystemClock.uptimeMillis()<deadline);
        throw new IllegalStateException("Missing expected state");
    }

    String expect(Pattern target){
        try{return await(s->s.lookup(target),3500);}
        catch(IllegalStateException error){throw new IllegalStateException("Missing "+target);}
    }

    boolean has(Pattern target){return current.match(target)!=null;}

    Surface.Row find(Pattern target){
        expect(target);
        return current.match(target);
    }

    Rect locate(Pattern target){return find(target).area();}

    private void assertFocused(){
        AtomicReference<View> active=new AtomicReference<>();
        runOnMainSync(()->active.set(Surface.activeRoot()));
        if(current==null || active.get()!=current.root)throw new IllegalStateException("Probe lost focus");
    }

    void tap(Pattern target){
        // Setup only. A modal can exchange the focused window while a label is still visible.
        AtomicReference<Surface> previous=new AtomicReference<>();
        await(next->{
            Surface prior=previous.getAndSet(next);
            if(prior==null || prior.root!=next.root)return null;
            Surface.Row row=next.match(target);
            return row!=null && row.equals(prior.match(target))?row.label():null;
        },3500);
        tap(current.match(target).area());
    }
    record Swipe(double start,double end,int durationMs) {}
    record Stroke(Point start,int endY,int durationMs) {}

    void tap(Rect area){
        Point center=new Point(area.centerX(),area.centerY());
        pointer(new Stroke(center,center.y,0));
    }
    void swipe(Swipe swipe){
        Point start=new Point(width/2,(int)(height*swipe.start));
        pointer(new Stroke(start,(int)(height*swipe.end),swipe.durationMs));
    }

    private void send(MotionEvent event){
        event.setSource(InputDevice.SOURCE_TOUCHSCREEN);
        try{sendPointerSync(event);}finally{event.recycle();}
    }

    private void pointer(Stroke stroke){
        assertFocused();
        int x=stroke.start.x,y=stroke.start.y,end=stroke.endY,duration=stroke.durationMs;
        long downTime=SystemClock.uptimeMillis();
        if(action!=null){
            if(duration==0)action.touch=stroke.start;
            action.down=now();
        }else setupDown=now();
        send(MotionEvent.obtain(downTime,SystemClock.uptimeMillis(),MotionEvent.ACTION_DOWN,x,y,0));
        long elapsed=SystemClock.uptimeMillis()-downTime;
        while(elapsed<duration){
            float position=y+(end-y)*elapsed/(float)duration;
            send(MotionEvent.obtain(downTime,SystemClock.uptimeMillis(),MotionEvent.ACTION_MOVE,x,position,0));
            SystemClock.sleep(10);
            elapsed=SystemClock.uptimeMillis()-downTime;
        }
        if(action!=null)action.up=now();
        send(MotionEvent.obtain(downTime,SystemClock.uptimeMillis(),MotionEvent.ACTION_UP,x,end,0));
    }

    void type(String text){
        assertFocused();
        KeyEvent[] keys=KeyCharacterMap.load(KeyCharacterMap.VIRTUAL_KEYBOARD).getEvents(text.toCharArray());
        action.down=now();
        for(int i=0;i<keys.length;i++){
            if(i==keys.length-1)action.up=now();
            sendKeySync(KeyEvent.changeTimeRepeat(keys[i],SystemClock.uptimeMillis(),0));
        }
    }

    void dismissKeyboard(){
        assertFocused();
        runOnMainSync(()->current.root.getWindowInsetsController().hide(WindowInsets.Type.ime()));
    }

    void control(int trial,Rect tab,Pattern marker) throws Exception {
        Observation sample=new Observation("control",trial,s->s.lookup(marker),s->null);
        action=sample;
        sample.mainRoot=mainRoot;
        boolean active=trial%2!=0;
        if(active)runOnMainSync(sample::start);
        try{
            tap(tab);
            SystemClock.sleep(400);
        }finally{
            long end=now();
            if(active)runOnMainSync(sample::stop);
            action=null;
            emit("control",sample.json().put("active",active).put("end",end).toString());
            frames.flush(lines->emit("frames",lines));
        }
        expect(marker);
        SystemClock.sleep(120);
    }

    void measure(Observation sample,Runnable input) throws Exception {
        action=sample;
        sample.mainRoot=mainRoot;
        runOnMainSync(sample::start);
        try{
            input.run();
            if(sample.awaitDraw())sample.observed=now();
            SystemClock.sleep(160);
            String verified=await(sample.goal,200);
            if(sample.observed==0)sample.observed=now();
            sample.verify(verified);
        }catch(IllegalStateException error){
            sample.error=error.toString();
            throw error;
        }finally{
            runOnMainSync(sample::stop);
            lastMainDraw=Math.max(lastMainDraw,sample.lastMainDraw);
            emit("trial",sample.json().toString());
            frames.flush(lines->emit("frames",lines));
            if(sample.trial==0 && current!=null)inspect(sample.name);
            action=null;
        }
    }
}
