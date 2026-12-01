package com.margelo.rnnitrosqlite

import android.system.Os
import androidx.annotation.Keep
import com.margelo.nitro.NitroModules

@Keep
internal object SQLiteDirectories {
  @JvmStatic
  fun configure(): String {
    val context = checkNotNull(NitroModules.applicationContext) {
      "NitroSQLite needs the application context to locate its databases"
    }
    val directory = context.filesDir.absolutePath
    Os.setenv("SQLITE_TMPDIR", context.cacheDir.absolutePath, true)
    return directory
  }
}
