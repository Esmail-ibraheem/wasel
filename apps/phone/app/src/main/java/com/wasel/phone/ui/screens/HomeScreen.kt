package com.wasel.phone.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.wasel.phone.R
import com.wasel.phone.ui.AppViewModel
import java.text.DateFormat
import java.util.Date

/** Main screen (requirements §8 "الشاشة الرئيسية للهاتف"). */
@Composable
fun HomeScreen(vm: AppViewModel) {
    val status by vm.status.collectAsState()
    val pending by vm.pendingCount.collectAsState()
    val last by vm.lastEvent.collectAsState()
    val busy by vm.busy.collectAsState()
    val df = DateFormat.getDateTimeInstance(DateFormat.SHORT, DateFormat.SHORT)

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(status.businessName ?: stringResource(R.string.not_registered), style = MaterialTheme.typography.headlineSmall)
        status.deviceId?.let { Text(it, style = MaterialTheme.typography.bodySmall) }

        Card {
            Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                StatusLine(status.listenerEnabled, stringResource(R.string.access_granted), stringResource(R.string.access_missing))
                val connOk = status.registered && status.lastSyncOk && status.accessStatus == "ACTIVE"
                StatusLine(
                    connOk,
                    stringResource(R.string.server_connected),
                    when {
                        !status.registered -> stringResource(R.string.not_registered)
                        status.accessStatus != "ACTIVE" && status.accessStatus != "UNKNOWN" -> stringResource(R.string.business_inactive, status.accessStatus)
                        else -> stringResource(R.string.server_disconnected, status.lastSyncError ?: "")
                    },
                )
                StatusLine(status.batteryExempt, stringResource(R.string.battery_ok), stringResource(R.string.battery_missing))
                Text(stringResource(R.string.pending_count, pending), style = MaterialTheme.typography.bodyMedium)
                Text(stringResource(R.string.last_sync, if (status.lastSyncAt > 0) df.format(Date(status.lastSyncAt)) else "—"), style = MaterialTheme.typography.bodyMedium)
            }
        }

        Card {
            Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(stringResource(R.string.last_captured), style = MaterialTheme.typography.labelLarge)
                val e = last
                if (e == null) Text(stringResource(R.string.nothing_yet), style = MaterialTheme.typography.bodyMedium)
                else {
                    Text("${e.appName} · ${df.format(Date(e.postedAt))} · ${e.status}", style = MaterialTheme.typography.bodySmall)
                    e.title?.let { Text(it, style = MaterialTheme.typography.titleSmall) }
                    Text(e.text, style = MaterialTheme.typography.bodyMedium)
                }
            }
        }

        Button(onClick = { vm.testConnection() }, Modifier.fillMaxWidth(), enabled = status.registered && !busy) { Text(stringResource(R.string.test_connection)) }
        Button(onClick = { vm.sendTestNotification() }, Modifier.fillMaxWidth(), enabled = status.listenerEnabled) { Text(stringResource(R.string.send_test)) }
        OutlinedButton(onClick = { vm.flushQueue() }, Modifier.fillMaxWidth(), enabled = status.registered && pending > 0) { Text(stringResource(R.string.flush_queue)) }
        OutlinedButton(onClick = { vm.openNotificationAccessSettings() }, Modifier.fillMaxWidth()) { Text(stringResource(R.string.open_access_settings)) }
        if (!status.batteryExempt) OutlinedButton(onClick = { vm.requestBatteryExemption() }, Modifier.fillMaxWidth()) { Text(stringResource(R.string.battery_button)) }

        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            Text(status.baseUrl, style = MaterialTheme.typography.bodySmall)
            TextButton(onClick = { vm.unregister() }) { Text(stringResource(R.string.unregister)) }
        }
    }
}
