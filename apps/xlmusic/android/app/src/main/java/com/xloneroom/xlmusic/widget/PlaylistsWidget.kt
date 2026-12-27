package com.xloneroom.xlmusic.widget

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context

/**
 * Виджет «Плейлисты»: три последних плейлиста и кнопка «Микс».
 * Тап по строке открывает приложение сразу на нужном плейлисте.
 */
class PlaylistsWidget : AppWidgetProvider() {

    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        WidgetSupport.updatePlaylists(context)
    }

    override fun onReceive(context: Context, intent: android.content.Intent) {
        super.onReceive(context, intent)
        if (intent.action == "com.xloneroom.xlmusic.WIDGET_SUMMARY") {
            WidgetSupport.updatePlaylists(context)
        }
    }
}
