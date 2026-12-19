package com.lofuyu.borderledger.probe.test;

import android.os.Handler;
import android.os.HandlerThread;
import android.os.SystemClock;
import android.view.FrameMetrics;
import android.view.Window;
import org.json.JSONArray;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Consumer;

final class FrameCollector implements Window.OnFrameMetricsAvailableListener {
    private final HandlerThread thread=new HandlerThread("PulseTimingFrameMetrics");
    private final List<JSONArray> frames=new ArrayList<>();
    private long offset,latestVsync;

    void attach(Window window){
        thread.start();
        offset=Observation.now()-System.nanoTime();
        window.addOnFrameMetricsAvailableListener(this,new Handler(thread.getLooper()));
    }

    @Override public synchronized void onFrameMetricsAvailable(Window window,FrameMetrics info,int lost){
        frames.add(new JSONArray()
            .put(info.getMetric(FrameMetrics.FRAME_TIMELINE_VSYNC_ID))
            .put(info.getMetric(FrameMetrics.INTENDED_VSYNC_TIMESTAMP)+offset)
            .put(info.getMetric(FrameMetrics.TOTAL_DURATION))
            .put(info.getMetric(FrameMetrics.DEADLINE))
            .put(info.getMetric(FrameMetrics.INPUT_HANDLING_DURATION))
            .put(info.getMetric(FrameMetrics.LAYOUT_MEASURE_DURATION))
            .put(info.getMetric(FrameMetrics.DRAW_DURATION))
            .put(lost)
            .put(info.getMetric(FrameMetrics.VSYNC_TIMESTAMP)));
        latestVsync=Math.max(latestVsync,info.getMetric(FrameMetrics.VSYNC_TIMESTAMP));
        notifyAll();
    }

    synchronized long drain(long target) throws InterruptedException {
        long end=SystemClock.uptimeMillis()+1500;
        while(latestVsync<target){
            long remaining=end-SystemClock.uptimeMillis();
            if(remaining<=0)break;
            wait(remaining);
        }
        return latestVsync;
    }

    synchronized void flush(Consumer<String> emit){
        for(int i=0;i<frames.size();i+=30){
            emit.accept(frames.subList(i,Math.min(i+30,frames.size())).toString());
        }
        frames.clear();
    }
}
