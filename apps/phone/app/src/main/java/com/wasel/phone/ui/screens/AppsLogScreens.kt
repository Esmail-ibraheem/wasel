package com.wasel.phone.ui.screens

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.wasel.phone.R
import com.wasel.phone.data.EventStatus
import com.wasel.phone.ui.AppViewModel
import java.text.DateFormat
import java.util.Date

/** Manage the allow-list after setup (requirements §8 "إدارة التطبيقات"). */
@Composable
fun AppsScreen(vm: AppViewModel) {
    Column(Modifier.fillMaxSize().padding(16.dp)) { StepApps(vm, onNext = null) }
}

/** Local log: every captured notification with its local/server state (requirements §8 "التخزين المحلي"). */
@Composable
fun LogScreen(vm: AppViewModel) {
    val events by vm.recentEvents.collectAsState()
    val df = DateFormat.getDateTimeInstance(DateFormat.SHORT, DateFormat.SHORT)
    LazyColumn(Modifier.fillMaxSize().padding(16.dp)) {
        item { Text(stringResource(R.string.nav_log), style = MaterialTheme.typography.headlineSmall, modifier = Modifier.padding(bottom = 8.dp)) }
        if (events.isEmpty()) item { Text(stringResource(R.string.nothing_yet)) }
        items(events, key = { it.id }) { e ->
            Card(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                Column(Modifier.padding(12.dp)) {
                    Text("${e.appName} · ${df.format(Date(e.postedAt))}", style = MaterialTheme.typography.labelMedium)
                    e.title?.let { Text(it, style = MaterialTheme.typography.titleSmall) }
                    Text(e.text, style = MaterialTheme.typography.bodyMedium)
                    val state = when (e.status) {
                        EventStatus.UPLOADED -> stringResource(R.string.st_uploaded)
                        EventStatus.UPLOAD_FAILED -> stringResource(R.string.st_failed, e.attempts, e.lastError ?: "")
                        EventStatus.PENDING_UPLOAD -> stringResource(R.string.st_pending)
                        EventStatus.IGNORED_BY_SERVER -> stringResource(R.string.st_ignored)
                        else -> stringResource(R.string.st_captured)
                    }
                    Text(state + (if (e.isTest) " · " + stringResource(R.string.test_badge) else ""), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.primary)
                }
            }
        }
    }
}
