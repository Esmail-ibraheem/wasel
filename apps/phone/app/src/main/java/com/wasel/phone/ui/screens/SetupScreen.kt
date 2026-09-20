package com.wasel.phone.ui.screens

import android.os.Build
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import com.wasel.phone.R
import com.wasel.phone.ui.AppViewModel
import com.wasel.phone.ui.InstalledApp

/** First-run wizard (requirements §8 "الإعداد الأولي"): explain → notification access → choose apps → register → test. */
@Composable
fun SetupScreen(vm: AppViewModel, modifier: Modifier = Modifier) {
    val status by vm.status.collectAsState()
    var step by remember { mutableStateOf(0) }
    val steps = 5

    Column(modifier.fillMaxSize().padding(20.dp)) {
        Text(stringResource(R.string.app_name), style = MaterialTheme.typography.headlineMedium)
        Text(stringResource(R.string.setup_step, step + 1, steps), style = MaterialTheme.typography.labelMedium)
        LinearProgressIndicator(progress = { (step + 1f) / steps }, modifier = Modifier.fillMaxWidth().padding(vertical = 12.dp))

        when (step) {
            0 -> StepIntro(onNext = { step = 1 })
            1 -> StepAccess(vm, enabled = status.listenerEnabled, onNext = { step = 2 })
            2 -> StepApps(vm, onNext = { step = 3 })
            3 -> StepRegister(vm, registered = status.registered, onNext = { step = 4 })
            else -> StepDone(vm, status.batteryExempt) { vm.finishSetup() }
        }
    }
}

@Composable
private fun StepIntro(onNext: () -> Unit) {
    Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(stringResource(R.string.setup_intro_title), style = MaterialTheme.typography.titleLarge)
        Text(stringResource(R.string.setup_intro_body))
        Card { Text(stringResource(R.string.setup_disclosure), Modifier.padding(14.dp), style = MaterialTheme.typography.bodyMedium) }
        Button(onClick = onNext, Modifier.fillMaxWidth()) { Text(stringResource(R.string.setup_agree)) }
    }
}

@Composable
private fun StepAccess(vm: AppViewModel, enabled: Boolean, onNext: () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(stringResource(R.string.setup_access_title), style = MaterialTheme.typography.titleLarge)
        Text(stringResource(R.string.setup_access_body))
        StatusLine(ok = enabled, okText = stringResource(R.string.access_granted), badText = stringResource(R.string.access_missing))
        Button(onClick = { vm.openNotificationAccessSettings() }, Modifier.fillMaxWidth()) { Text(stringResource(R.string.open_access_settings)) }
        OutlinedButton(onClick = { vm.refreshStatus() }, Modifier.fillMaxWidth()) { Text(stringResource(R.string.recheck)) }
        Spacer(Modifier.height(8.dp))
        Button(onClick = onNext, Modifier.fillMaxWidth(), enabled = enabled) { Text(stringResource(R.string.next)) }
    }
}

@Composable
fun StepApps(vm: AppViewModel, onNext: (() -> Unit)?) {
    val allowed by vm.allowedApps.collectAsState()
    var installed by remember { mutableStateOf<List<InstalledApp>?>(null) }
    var manualPkg by remember { mutableStateOf("") }
    var manualLabel by remember { mutableStateOf("") }
    LaunchedEffect(Unit) { installed = vm.installedApps() }
    val allowedByPkg = allowed.associateBy { it.packageName }

    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(stringResource(R.string.setup_apps_title), style = MaterialTheme.typography.titleLarge)
        Text(stringResource(R.string.setup_apps_body), style = MaterialTheme.typography.bodyMedium)
        LazyColumn(Modifier.weight(1f, fill = true), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            if (allowed.isNotEmpty()) {
                item { Text(stringResource(R.string.apps_allowed_header), style = MaterialTheme.typography.labelLarge) }
                items(allowed, key = { "a:" + it.packageName }) { a ->
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        Checkbox(checked = a.enabled, onCheckedChange = { vm.setAppEnabled(a.packageName, it) })
                        Column(Modifier.weight(1f)) {
                            Text(a.label)
                            Text(a.packageName + if (!a.installed) "  · " + stringResource(R.string.not_installed) else "", style = MaterialTheme.typography.bodySmall)
                        }
                        TextButton(onClick = { vm.removeApp(a.packageName) }) { Text(stringResource(R.string.remove)) }
                    }
                }
            }
            item { Text(stringResource(R.string.apps_installed_header), style = MaterialTheme.typography.labelLarge, modifier = Modifier.padding(top = 8.dp)) }
            val list = installed
            if (list == null) item { CircularProgressIndicator() }
            else items(list.filter { it.packageName !in allowedByPkg }, key = { "i:" + it.packageName }) { app ->
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(app.label)
                        Text(app.packageName, style = MaterialTheme.typography.bodySmall)
                    }
                    TextButton(onClick = { vm.addApp(app.packageName, app.label) }) { Text(stringResource(R.string.add)) }
                }
            }
            item {
                Column(Modifier.padding(top = 8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(stringResource(R.string.apps_manual_header), style = MaterialTheme.typography.labelLarge)
                    OutlinedTextField(manualPkg, { manualPkg = it }, label = { Text("package name") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(manualLabel, { manualLabel = it }, label = { Text(stringResource(R.string.app_label)) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedButton(onClick = { vm.addApp(manualPkg, manualLabel); manualPkg = ""; manualLabel = "" }, enabled = manualPkg.contains('.')) { Text(stringResource(R.string.add)) }
                }
            }
        }
        if (onNext != null) Button(onClick = onNext, Modifier.fillMaxWidth(), enabled = allowed.any { it.enabled }) { Text(stringResource(R.string.next)) }
    }
}

@Composable
private fun StepRegister(vm: AppViewModel, registered: Boolean, onNext: () -> Unit) {
    val status by vm.status.collectAsState()
    val busy by vm.busy.collectAsState()
    var url by remember { mutableStateOf(status.baseUrl) }
    var user by remember { mutableStateOf("") }
    var pass by remember { mutableStateOf("") }
    var device by remember { mutableStateOf(Build.MODEL ?: "") }

    Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(stringResource(R.string.setup_register_title), style = MaterialTheme.typography.titleLarge)
        Text(stringResource(R.string.setup_register_body), style = MaterialTheme.typography.bodyMedium)
        if (registered) {
            StatusLine(ok = true, okText = stringResource(R.string.registered_as, status.businessName ?: ""), badText = "")
            Button(onClick = onNext, Modifier.fillMaxWidth()) { Text(stringResource(R.string.next)) }
            TextButton(onClick = { vm.unregister() }) { Text(stringResource(R.string.unregister)) }
        } else {
            OutlinedTextField(url, { url = it }, label = { Text(stringResource(R.string.server_url)) }, singleLine = true, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(user, { user = it }, label = { Text(stringResource(R.string.username)) }, singleLine = true, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(pass, { pass = it }, label = { Text(stringResource(R.string.password)) }, singleLine = true, visualTransformation = PasswordVisualTransformation(), modifier = Modifier.fillMaxWidth())
            OutlinedTextField(device, { device = it }, label = { Text(stringResource(R.string.device_name)) }, singleLine = true, modifier = Modifier.fillMaxWidth())
            Button(
                onClick = { vm.setBaseUrl(url); vm.register(user, pass, device) { } },
                Modifier.fillMaxWidth(),
                enabled = !busy && user.isNotBlank() && pass.isNotBlank() && url.startsWith("http"),
            ) {
                if (busy) CircularProgressIndicator(Modifier.width(18.dp).height(18.dp)) else Text(stringResource(R.string.register_phone))
            }
        }
    }
}

@Composable
private fun StepDone(vm: AppViewModel, batteryExempt: Boolean, onFinish: () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(stringResource(R.string.setup_done_title), style = MaterialTheme.typography.titleLarge)
        Text(stringResource(R.string.setup_done_body))
        if (!batteryExempt) {
            Card {
                Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(stringResource(R.string.battery_title), style = MaterialTheme.typography.titleMedium)
                    Text(stringResource(R.string.battery_body), style = MaterialTheme.typography.bodyMedium)
                    OutlinedButton(onClick = { vm.requestBatteryExemption() }) { Text(stringResource(R.string.battery_button)) }
                }
            }
        }
        Button(onClick = { vm.sendTestNotification() }, Modifier.fillMaxWidth()) { Text(stringResource(R.string.send_test)) }
        Button(onClick = onFinish, Modifier.fillMaxWidth()) { Text(stringResource(R.string.finish)) }
    }
}

@Composable
fun StatusLine(ok: Boolean, okText: String, badText: String) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(if (ok) "●" else "●", color = if (ok) MaterialTheme.colorScheme.secondary else MaterialTheme.colorScheme.error)
        Spacer(Modifier.width(8.dp))
        Text(if (ok) okText else badText)
    }
}
