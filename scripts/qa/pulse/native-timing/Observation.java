package com.lofuyu.borderledger.probe.test;

import android.graphics.Point;
import android.os.SystemClock;
import android.view.*;
import org.json.JSONObject;
import org.json.JSONArray;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.function.Function;

final class Observation implements Choreographer.VsyncCallback,ViewTreeObserver.OnDrawListener {
    final String name;
    final int trial;
    final Function<Surface,String> goal;
    final Function<Surface,String> feedback;
    volatile long down,draw;
    long up,feedbackDraw,feedbackFrame,frame,observed,lastMainDraw;
    private long vsync,frameTime;
    View mainRoot;
    private boolean active;
    boolean offline;
    private final JSONArray draws=new JSONArray();
    private final JSONArray signals=new JSONArray();
    private long scanNanos;
    private final CountDownLatch ready=new CountDownLatch(1);
    private int scans;
    Point touch;
    private ViewTreeObserver tree;
    String result,error,signal;

    Observation(String name,int trial,Function<Surface,String> goal,Function<Surface,String> feedback){
        this.name=name;
        this.trial=trial;
        this.goal=goal;
        this.feedback=feedback;
    }

    static long now(){return SystemClock.elapsedRealtimeNanos();}

    void start(){
        active=true;
        Choreographer.getInstance().postVsyncCallback(this);
    }

    private void detach(){
        if(tree!=null && tree.isAlive())tree.removeOnDrawListener(this);
        tree=null;
    }

    void stop(){
        active=false;
        detach();
        Choreographer.getInstance().removeVsyncCallback(this);
    }

    @Override public void onVsync(Choreographer.FrameData data){
        if(!active)return;
        vsync=data.getPreferredFrameTimeline().getVsyncId();
        frameTime=data.getFrameTimeNanos();
        View current=Surface.activeRoot();
        if(current!=null && current.getViewTreeObserver()!=tree){
            detach();
            tree=current.getViewTreeObserver();
            tree.addOnDrawListener(this);
        }
        Choreographer.getInstance().postVsyncCallback(this);
    }

    @Override public void onDraw(){
        if(!active)return;
        if(down==0)return;
        View root=Surface.activeRoot();
        if(root==null || root.getViewTreeObserver()!=tree)return;
        long start=now();
        if(root!=mainRoot)frameTime=0;
        else lastMainDraw=frameTime;
        record(new Surface(root,name),start);
        scanNanos+=now()-start;
        scans++;
    }

    boolean awaitDraw() throws InterruptedException {return ready.await(3300,TimeUnit.MILLISECONDS);}

    private void record(Surface surface,long at){
        String value=goal.apply(surface);
        if(value!=null)ready.countDown();
        if(offline)value=null;
        String first=surface.ripple(touch);
        if(first==null)first=feedback.apply(surface);
        if(value!=null){
            draws.put(new JSONArray().put(vsync).put(at).put(frameTime));
            if(draw==0){
                result=value;
                frame=vsync;
                draw=at;
            }
            if(first==null)first=value;
        }
        if(first!=null)recordFeedback(first,at);
    }

    private void recordFeedback(String first,long at){
        signals.put(new JSONArray().put(vsync).put(at).put(frameTime).put(first));
        if(feedbackDraw!=0)return;
        signal=first;
        feedbackDraw=at;
        feedbackFrame=vsync;
    }

    void verify(String verified){
        if(result==null)result=verified;
        if(!name.equals("activity-scroll") && !result.equals(verified))throw new IllegalStateException("Unstable row");
    }

    JSONObject json() throws Exception {
        return new JSONObject().put("name",name).put("trial",trial)
            .put("offline",offline).put("down",down).put("up",up).put("draw",draw).put("frame",frame)
            .put("feedbackDraw",feedbackDraw).put("feedbackFrame",feedbackFrame).put("signal",signal)
            .put("draws",draws).put("signals",signals).put("scanNanos",scanNanos).put("scans",scans)
            .put("observed",observed).put("result",result).put("error",error);
    }
}
