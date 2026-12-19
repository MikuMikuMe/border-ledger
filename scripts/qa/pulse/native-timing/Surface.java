package com.lofuyu.borderledger.probe.test;

import android.graphics.Point;
import android.graphics.Rect;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.LayerDrawable;
import android.graphics.drawable.RippleDrawable;
import android.view.*;
import android.view.inspector.WindowInspector;
import android.view.inputmethod.InputMethodManager;
import android.widget.*;
import java.util.*;
import java.util.regex.Pattern;

final class Surface {
    static final String PACKAGE="com.lofuyu.borderledger.probe";
    static final String FIELD="Search or add a category";
    static final String ACTIVITY="Open activity: ";
    final List<Row> rows=new ArrayList<>();
    private static final String OPTIONS="Category options";
    final boolean ime;
    private boolean pulling,connected;
    private Rect pressed;
    final View root;
    private final int[] offset=new int[2];
    private final String scenario;

    record Row(String label, Rect area, boolean enabled, boolean focused, String value) {}

    enum Search {
        OPEN("","Food"), INITIAL("r","Food / Groceries"), COMPLETE("rent","Rent");
        final String text,first;

        Search(String text,String first){this.text=text;this.first=first;}

        boolean incomplete(String value){
            return value!=null && text.startsWith(value) && !value.equals(text);
        }

        boolean currentAction(String create){
            if(this==INITIAL)return "Create “r”".equals(create);
            return create==null;
        }
    }

    static View activeRoot() {
        for(View root:WindowInspector.getGlobalWindowViews()){
            if(!root.hasWindowFocus())continue;
            if(root.isShown() && PACKAGE.equals(root.getContext().getPackageName()))return root;
        }
        return null;
    }

    Surface(View view,String scenario){
        this.scenario=scenario;
        root=view;
        root.getLocationOnScreen(offset);
        WindowInsets insets=view.getRootWindowInsets();
        ime=insets!=null && insets.isVisible(WindowInsets.Type.ime());
        visit(view);
    }

    private static String text(CharSequence value){
        return value==null?"":value.toString().trim().replace("\u200B","").replace('\u00A0',' ').replace('\u202F',' ');
    }

    private void visit(View view){
        if(view.getVisibility()!=View.VISIBLE || view.getAlpha()<=0)return;
        if(view instanceof ImageView && view.getClass().getSimpleName().equals("CircleImageView"))pulling=view.getGlobalVisibleRect(new Rect());
        if(view.isPressed())readRipple(view);
        readLabel(view);
        if(view instanceof ViewGroup group){
            for(int i=0;i<group.getChildCount();i++)visit(group.getChildAt(i));
        }
    }

    private static boolean hasRipple(Drawable source){
        if(source instanceof RippleDrawable)return true;
        if(source instanceof LayerDrawable layers){
            for(int i=0;i<layers.getNumberOfLayers();i++)if(hasRipple(layers.getDrawable(i)))return true;
        }
        return false;
    }

    private void readRipple(View view){
        if(!hasRipple(view.getBackground()) && !hasRipple(view.getForeground()))return;
        Rect area=new Rect();
        if(!view.getGlobalVisibleRect(area))return;
        area.offset(offset[0],offset[1]);
        pressed=area;
    }

    String ripple(Point touch){
        if(pressed==null || touch==null)return null;
        return pressed.contains(touch.x,touch.y)?"Touch ripple":null;
    }

    String movement(Row before){
        for(Row row:rows)if(before.label().equals(row.label()) && !before.area().equals(row.area()))return "Activity row moved";
        return null;
    }

    private void readLabel(View view){
        String label=text(view.getContentDescription());
        if(label.isEmpty() && view instanceof TextView)label=text(((TextView)view).getText());
        if(label.isEmpty())return;
        if(relevant(label))add(view,label);
    }

    private boolean relevant(String label){
        if(label.contains("Checking")||label.contains("Refreshing"))return true;
        if(scenario.startsWith("activity"))return label.startsWith(ACTIVITY);
        if(scenario.startsWith("spending"))return label.contains("CAD");
        if(scenario.startsWith("recurring"))return label.startsWith("Open recurring:");
        return true;
    }

    private void add(View view,String label){
        Rect area=new Rect();
        if(!view.getGlobalVisibleRect(area) || area.isEmpty())return;
        area.offset(offset[0],offset[1]);
        String value=view instanceof EditText?text(((EditText)view).getText()):null;
        if(value!=null && FIELD.equals(label))connected=ready(view);
        rows.add(new Row(label,area,view.isEnabled(),view.hasFocus(),value));
    }

    private static boolean ready(View input){
        InputMethodManager manager=input.getContext().getSystemService(InputMethodManager.class);
        return manager.isActive(input) && manager.isAcceptingText();
    }

    Row match(Pattern target){
        for(Row row:rows)if(row.enabled() && target.matcher(row.label()).matches())return row;
        return null;
    }

    String lookup(Pattern target){
        Row row=match(target);
        return row==null?null:row.label();
    }

    String first(String prefix){
        for(Row row:rows)if(row.enabled() && row.label().startsWith(prefix))return row.label();
        return null;
    }

    String refreshSignal(Pattern checking){
        return pulling?"Refresh indicator":lookup(checking);
    }

    String query(){
        for(Row row:rows){
            if(!row.focused())continue;
            if(row.enabled() && FIELD.equals(row.label()))return row.value();
        }
        return null;
    }

    private String firstOption(){
        boolean inOptions=false;
        for(Row row:rows){
            if(inOptions && row.enabled())return row.label();
            if(OPTIONS.equals(row.label()))inOptions=true;
        }
        return null;
    }

    String picker(Search search){
        if(!ime || !connected)return null;
        if(!search.text.equalsIgnoreCase(query()))return null;
        if(!search.currentAction(first("Create “")))return null;
        return search.first.equals(firstOption())?search.first:null;
    }

    String labels(){
        List<String> labels=new ArrayList<>();
        for(Row row:rows)labels.add(row.label()+(row.focused()?"*":""));
        String text="IME="+ime+" connected="+connected+" query="+query()+" "+String.join(" | ",labels);
        return text.substring(0,Math.min(text.length(),2000));
    }
}
