package com.lofuyu.borderledger.probe.test;

import android.graphics.Rect;
import android.os.Bundle;
import android.os.SystemClock;
import java.util.Locale;
import java.util.function.Function;
import java.util.regex.Pattern;
import com.lofuyu.borderledger.probe.test.Surface.Search;
import com.lofuyu.borderledger.probe.test.PulseTiming.Swipe;

final class Scenarios {
    private final PulseTiming ui;
    private final int total;
    private final int loops;
    private final String flow;
    private final boolean offline;
    private static final Pattern OFFLINE=Pattern.compile(".*(offline|Try again|could not load).*",Pattern.CASE_INSENSITIVE);
    private static final Pattern REFRESH=Pattern.compile(".*(Checking|Refreshing).*",Pattern.CASE_INSENSITIVE);
    private static final Pattern CHOOSE=label("Choose category(?:,.*)?");
    private static final Pattern ENTER=label("Enter manually");
    private static final Pattern MORE=label("More");
    private static final Pattern ACTIVITY=label("Activity");
    private static final Swipe SCROLL_DOWN=new Swipe(.73,.32,260);
    private static final Swipe SCROLL_UP=new Swipe(.32,.73,260);
    private static final Swipe PULL_TO_REFRESH=new Swipe(.32,.77,330);

    private static Pattern label(String text){return Pattern.compile(text,Pattern.CASE_INSENSITIVE);}

    Scenarios(PulseTiming ui,Bundle args){
        this.ui=ui;
        total=Integer.parseInt(args.getString("total"));
        loops=Integer.parseInt(args.getString("loops"));
        String scenario=args.getString("flow");
        flow="plain".equals(scenario)?"control":scenario;
        offline=args.getString("chooser").contains(" offline ");
    }

    private static String money(int cents){
        return Pattern.quote(String.format(Locale.US,"%,d.%02d",cents/100,cents%100));
    }

    private Pattern expected(String route,int revision){
        String amount=money(total+revision);
        return switch(route){
            case "spending" -> Pattern.compile("(?:CAD "+amount+"|"+amount+" CAD)");
            case "activity" -> Pattern.compile("Open activity: Bakery r"+revision+" · (?:CAD "+money(325+revision)+"|[-−]"+money(325+revision)+" CAD)(?: · .*)?");
            case "recurring" -> Pattern.compile("Open recurring: Monthly r"+revision+" · (?:CAD 10\\.00|10\\.00 CAD)(?: · .*)?");
            case "review" -> Pattern.compile("Review Fixture merchant · (?:CAD 12\\.99|12\\.99 CAD)(?: · .*)?");
            case "more" -> Pattern.compile("Budget(?:,.*| · .*)?");
            default -> throw new IllegalArgumentException("Unexpected route");
        };
    }

    void run() throws Exception {
        ui.expect(expected("spending",1));
        ui.inspect("home");
        switch(flow){
            case "control" -> control();
            case "focus" -> focus();
            case "tabs" -> tabs();
            case "picker" -> picker();
            case "scroll" -> scroll();
            case "spending","activity","recurring" -> refresh();
            default -> throw new IllegalArgumentException("Unexpected flow");
        }
    }

    private void focus(){
        toActivity();
        new FocusProbe(ui).inspect();
    }

    private void control() throws Exception {
        Pattern more=expected("more",1);
        Rect tab=ui.locate(MORE);
        ui.tap(tab);
        ui.expect(more);
        SystemClock.sleep(1000);
        for(int i=0;i<=loops*2;i++)ui.control(i,tab,more);
    }

    private void tab(String route,Pattern trigger,int trial) throws Exception {
        Rect area=ui.locate(trigger);
        Pattern expected=expected(route,1);
        ui.measure(new Observation(route+"-tab",trial,s->s.lookup(expected),s->null),()->ui.tap(area));
    }

    private void tabs() throws Exception {
        for(int i=0;i<=loops;i++){
            tab("activity",ACTIVITY,i);
            tab("review",label("Review"),i);
            tab("more",MORE,i);
            tab("spending",label("Pulse|Overview|Spending"),i);
        }
    }

    private void toActivity(){
        ui.tap(ACTIVITY);
        ui.expect(expected("activity",1));
    }

    private static String readyAmount(Surface surface){
        if(!surface.ime)return null;
        for(Surface.Row row:surface.rows){
            if(!row.focused() || !row.enabled())continue;
            if("Amount".equals(row.label()))return row.label();
        }
        return null;
    }

    private void awaitKeyboard(long activityDown,long addDown){
        long firstAmount=Observation.now(),ready=0;
        try{
            ui.await(Scenarios::readyAmount,3500);
            ready=Observation.now();
        }finally{
            ui.emit("setup","activityDown="+activityDown+" addDown="+addDown+" firstAmount="+firstAmount+" imeReady="+ready);
        }
    }

    private void picker() throws Exception {
        toActivity();
        long activityDown=ui.setupDown;
        if(Search.COMPLETE.currentAction("Create “ren”"))throw new IllegalStateException("Stale picker action");
        ui.tap(label("Add transaction"));
        long addDown=ui.setupDown;
        ui.expect(label("Enter manually|Amount"));
        if(ui.has(ENTER))ui.tap(ENTER);
        ui.await(s->s.first("Amount"),4000);
        awaitKeyboard(activityDown,addDown);
        ui.dismissKeyboard();
        ui.await(s->s.ime?null:"dismissed",2000);
        SystemClock.sleep(250);
        for(int i=0;i<=loops;i++)pickerTrial(i);
    }

    private void pickerTrial(int i) throws Exception {
        Rect choice=ui.locate(CHOOSE);
        if(i==0)ui.inspect("draft");
        ui.measure(new Observation("picker-open",i,s->s.picker(Search.OPEN),s->s.first(Surface.FIELD)),()->ui.tap(choice));
        SystemClock.sleep(300);
        query(i,Search.INITIAL);
        query(i,Search.COMPLETE);
        Rect rent=ui.locate(label("Rent"));
        ui.measure(new Observation("picker-return",i,s->s.first("Choose category, Rent"),s->null),()->ui.tap(rent));
        ui.await(s->s.ime?null:"dismissed",2000);
        SystemClock.sleep(250);
    }

    private void query(int i,Search search) throws Exception {
        boolean initial=search==Search.INITIAL;
        String name=initial?"picker-query":"picker-query-complete";
        Function<Surface,String> goal=s->s.picker(search);
        Observation sample=new Observation(name,i,goal,s->search.text.equalsIgnoreCase(s.query())?search.text:null);
        try{
            ui.measure(sample,()->ui.type(initial?"r":"ent"));
        }catch(IllegalStateException error){
            String value=ui.currentQuery();
            if(!search.incomplete(value))throw error;
            ui.inspect("lost-input");
            ui.tap(label(Surface.FIELD));
            ui.measure(new Observation(name+"-recovery",i,goal,s->null),()->ui.type(search.text.substring(value.length())));
        }
    }

    private void scroll() throws Exception {
        toActivity();
        for(int i=0;i<=loops;i++){
            boolean down=i%2==0;
            Surface.Row start=ui.find(label("Open activity: .*"));
            String before=start.label();
            Observation sample=new Observation("activity-scroll",i,s->{
                String after=s.first(Surface.ACTIVITY);
                return after==null||after.equals(before)?null:before+" -> "+after;
            },s->s.movement(start));
            ui.measure(sample,()->ui.swipe(down?SCROLL_DOWN:SCROLL_UP));
            SystemClock.sleep(700);
        }
    }

    private void refresh() throws Exception {
        if(flow.equals("activity"))toActivity();
        if(flow.equals("recurring")){
            ui.tap(MORE);
            ui.tap(label("Recurring(?:,.*| · .*)?"));
            ui.expect(expected("recurring",1));
        }
        for(int i=0;i<=loops;i++){
            Pattern changed=expected(flow,i+2);
            Pattern cached=expected(flow,1);
            Function<Surface,String> goal=offline?s->s.lookup(cached)==null?null:s.lookup(OFFLINE):s->s.lookup(changed);
            Observation sample=new Observation(flow+"-refresh",i,goal,s->s.refreshSignal(REFRESH));
            sample.offline=offline;
            ui.measure(sample,()->ui.swipe(PULL_TO_REFRESH));
            SystemClock.sleep(650);
            if(offline)ui.await(goal,2000);
        }
    }
}
