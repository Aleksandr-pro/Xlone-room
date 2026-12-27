package com.xloneroom.xlmusic.widget

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.os.Build
import com.xloneroom.xlmusic.PlaybackService

/**
 * Виджет «Сейчас играет»: обложка, название, артист и кнопки ⏮ ⏯ ⏭,
 * которые работают прямо с домашнего экрана.
 */
class PlayerWidget : AppWidgetProvider() {

    companion object {
        const val ACTION_TOGGLE = "com.xloneroom.xlmusic.WIDGET_TOGGLE"
        const val ACTION_NEXT = "com.xloneroom.xlmusic.WIDGET_NEXT"
        const val ACTION_PREV = "com.xloneroom.xlmusic.WIDGET_PREV"
    }

    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        WidgetSupport.updatePlayer(context)
    }

    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        val action = intent.action ?: return
        val command = when (action) {
            ACTION_TOGGLE -> """{"action":"toggle"}"""
            ACTION_NEXT -> """{"action":"next"}"""
            ACTION_PREV -> """{"action":"prev"}"""
            else -> return
        }
        val serviceIntent = Intent(context, PlaybackService::class.java).apply {
            this.action = PlaybackService.ACTION_COMMAND
            putExtra(PlaybackService.EXTRA_COMMAND, command)
        }
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(serviceIntent)
            } else {
                context.startService(serviceIntent)
            }
        } catch (t: Throwable) {
            // Android 12+ может запретить старт из фона — тогда просто откроем приложение.
            val open = Intent(context, com.xloneroom.xlmusic.MainActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(open)
        }
    }
}
