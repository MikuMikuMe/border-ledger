package com.lofuyu.borderledger.probe.test;

import android.graphics.Rect;
import android.os.SystemClock;
import android.view.*;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

final class FocusProbe {
    private final PulseTiming ui;

    FocusProbe(PulseTiming ui){this.ui=ui;}

    void inspect(){
        capture("before");
        for(int i=1;i<=3;i++){
            tab(false);
            capture("tab-"+i);
        }
        tab(true);
        capture("shift-tab");
    }

    private void tab(boolean reverse){
        ui.runOnMainSync(()->{
            if(!ui.activity.hasWindowFocus() || Surface.activeRoot()==null)throw new IllegalStateException("Probe lost focus");
        });
        int modifiers=reverse?KeyEvent.META_SHIFT_ON|KeyEvent.META_SHIFT_LEFT_ON:0;
        long start=SystemClock.uptimeMillis();
        for(int action:new int[]{KeyEvent.ACTION_DOWN,KeyEvent.ACTION_UP}){
            ui.sendKeySync(new KeyEvent(start,SystemClock.uptimeMillis(),action,KeyEvent.KEYCODE_TAB,0,modifiers,
                KeyCharacterMap.VIRTUAL_KEYBOARD,0,0,InputDevice.SOURCE_KEYBOARD));
        }
    }

    private void capture(String stage){
        SystemClock.sleep(500);
        ui.runOnMainSync(()->{
            View root=Surface.activeRoot();
            if(root==null)throw new IllegalStateException("Missing synthetic probe");
            View focus=ui.activity.getCurrentFocus();
            try{
                JSONArray chain=new JSONArray();
                for(View view=focus;view!=null;view=parent(view))chain.put(describe(view));
                JSONObject row=new JSONObject().put("step",stage).put("focused",focus!=null)
                    .put("activityFocused",ui.activity.hasWindowFocus()).put("rootAgrees",root.findFocus()==focus)
                    .put("touchMode",root.isInTouchMode()).put("ancestors",chain);
                ui.emit("focus",row.toString());
            }catch(JSONException error){throw new IllegalStateException(error);}
        });
    }

    private static View parent(View view){
        return view.getParent() instanceof View parent?parent:null;
    }

    private static JSONObject describe(View view) throws JSONException {
        Rect bounds=new Rect();
        boolean onScreen=view.getGlobalVisibleRect(bounds);
        return new JSONObject().put("class",view.getClass().getName()).put("id",view.getId())
            .put("alpha",view.getAlpha()).put("visibility",view.getVisibility())
            .put("importantForAccessibility",view.getImportantForAccessibility()).put("focused",view.isFocused())
            .put("focusable",view.isFocusable()).put("shown",view.isShown()).put("enabled",view.isEnabled())
            .put("onScreen",onScreen).put("bounds",bounds.flattenToString());
    }
}
