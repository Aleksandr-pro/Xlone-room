package com.xloneroom.xlmusic

/**
 * A track selection has one generation. Old network answers, error retries and
 * artwork callbacks can never mutate a newer selection. Main thread writes;
 * worker threads only check the volatile token.
 */
internal class PlaybackGeneration {
    @Volatile private var value = 0L
    private var counted = false
    fun begin(): Long { value += 1; counted = false; return value }
    fun cancel() { value += 1; counted = false }
    fun isCurrent(token: Long): Boolean = token == value
    fun current(): Long = value
    fun markStarted(token: Long): Boolean {
        if (!isCurrent(token) || counted) return false
        counted = true
        return true
    }
    fun restart(token: Long) { if (isCurrent(token)) counted = false }
}
