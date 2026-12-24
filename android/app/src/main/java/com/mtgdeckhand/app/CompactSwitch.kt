package com.mtgdeckhand.app

import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.scale

@Composable
internal fun CompactSwitch(checked:Boolean, onCheckedChange:(Boolean)->Unit, modifier:Modifier=Modifier) {
    Switch(checked, onCheckedChange, modifier.scale(.76f),colors=SwitchDefaults.colors(
        checkedTrackColor=Accent,checkedThumbColor=MaterialTheme.colorScheme.onSecondary))
}
