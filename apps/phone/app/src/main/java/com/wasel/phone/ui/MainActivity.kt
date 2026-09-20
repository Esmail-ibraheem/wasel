package com.wasel.phone.ui

import android.Manifest
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Apps
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.List
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import com.wasel.phone.R
import com.wasel.phone.ui.screens.AppsScreen
import com.wasel.phone.ui.screens.HomeScreen
import com.wasel.phone.ui.screens.LogScreen
import com.wasel.phone.ui.screens.SetupScreen

class MainActivity : ComponentActivity() {
    private val vm: AppViewModel by viewModels()

    private val askNotifications = registerForActivityResult(ActivityResultContracts.RequestPermission()) { }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (Build.VERSION.SDK_INT >= 33) askNotifications.launch(Manifest.permission.POST_NOTIFICATIONS)
        setContent { WaselTheme { Root(vm) } }
    }

    override fun onResume() {
        super.onResume()
        vm.refreshStatus()
    }
}

private val Ink = Color(0xFF12263A)
private val Saffron = Color(0xFFD99A1E)

@androidx.compose.runtime.Composable
fun WaselTheme(content: @androidx.compose.runtime.Composable () -> Unit) {
    val dark = isSystemInDarkTheme()
    val scheme = if (dark) darkColorScheme(primary = Saffron, secondary = Color(0xFF1F8A5B)) else lightColorScheme(primary = Ink, secondary = Color(0xFF1F8A5B), tertiary = Saffron)
    MaterialTheme(colorScheme = scheme, content = content)
}

@androidx.compose.runtime.Composable
fun Root(vm: AppViewModel) {
    val status by vm.status.collectAsState()
    val nav = rememberNavController()
    val snackbar = remember { SnackbarHostState() }
    val message by vm.message.collectAsState()
    val msgText = message?.let { messageText(it) }
    LaunchedEffect(message) {
        if (msgText != null) {
            snackbar.showSnackbar(msgText)
            vm.clearMessage()
        }
    }

    if (!status.setupDone) {
        Scaffold(snackbarHost = { SnackbarHost(snackbar) }) { pad ->
            SetupScreen(vm, Modifier.padding(pad))
        }
        return
    }

    val backStack by nav.currentBackStackEntryAsState()
    val route = backStack?.destination?.route ?: "home"
    Scaffold(
        snackbarHost = { SnackbarHost(snackbar) },
        bottomBar = {
            NavigationBar {
                NavigationBarItem(selected = route == "home", onClick = { nav.navigate("home") { launchSingleTop = true; popUpTo("home") } }, icon = { Icon(Icons.Default.Home, null) }, label = { Text(stringResource(R.string.nav_home)) })
                NavigationBarItem(selected = route == "apps", onClick = { nav.navigate("apps") { launchSingleTop = true; popUpTo("home") } }, icon = { Icon(Icons.Default.Apps, null) }, label = { Text(stringResource(R.string.nav_apps)) })
                NavigationBarItem(selected = route == "log", onClick = { nav.navigate("log") { launchSingleTop = true; popUpTo("home") } }, icon = { Icon(Icons.Default.List, null) }, label = { Text(stringResource(R.string.nav_log)) })
            }
        },
    ) { pad ->
        NavHost(nav, startDestination = "home", modifier = Modifier.padding(pad)) {
            composable("home") { HomeScreen(vm) }
            composable("apps") { AppsScreen(vm) }
            composable("log") { LogScreen(vm) }
        }
    }
}

@androidx.compose.runtime.Composable
private fun messageText(code: String): String {
    val key = code.substringAfter(":")
    val ok = code.startsWith("OK:")
    return when {
        ok && key == "register" -> stringResource(R.string.msg_registered)
        ok && key == "connection" -> stringResource(R.string.msg_connection_ok)
        ok && key == "test" -> stringResource(R.string.msg_test_sent)
        ok && key == "flush" -> stringResource(R.string.msg_flush)
        ok && key == "app_added" -> stringResource(R.string.msg_app_added)
        key == "credentials" -> stringResource(R.string.err_credentials)
        key == "forbidden" -> stringResource(R.string.err_forbidden)
        key == "inactive" || key == "BUSINESS_NOT_ACTIVE" -> stringResource(R.string.err_inactive)
        key == "limit" -> stringResource(R.string.err_limit)
        key == "network" -> stringResource(R.string.err_network)
        key == "revoked" -> stringResource(R.string.err_revoked)
        key == "notifications_disabled" -> stringResource(R.string.err_notifications_disabled)
        else -> stringResource(R.string.err_generic, key)
    }
}
