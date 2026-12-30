package com.xloneroom.xlmusic.widget

import android.content.Context
import android.content.Intent

/** Existing provider identity is retained so already placed widgets survive updates. */
class PlaylistsWidget : WidgetReceiver(true) {
    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        if (intent.action == "com.xloneroom.xlmusic.WIDGET_SUMMARY") {
            WidgetSupport.refreshFromReceiver(context, goAsync(), true)
        }
    }
}
