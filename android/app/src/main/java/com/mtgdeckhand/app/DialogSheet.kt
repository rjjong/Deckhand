package com.mtgdeckhand.app

import android.graphics.RenderEffect
import android.graphics.Shader
import android.os.Build
import android.view.View
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.Velocity
import androidx.compose.ui.unit.dp
import java.util.WeakHashMap
import kotlinx.coroutines.launch

// Blur only the window below the sheet. Two sibling prompts may overlap while
// switching screens, and nested dialogs have their own Compose host.
private val dimmedHosts = WeakHashMap<View, Int>()

@Composable
internal fun BlurBehindDialog() {
    val host = LocalView.current
    if (Build.VERSION.SDK_INT >= 31) DisposableEffect(host) {
        val count = dimmedHosts[host] ?: 0
        if (count == 0) {
            val radius = 7 * host.resources.displayMetrics.density
            host.setRenderEffect(RenderEffect.createBlurEffect(radius, radius, Shader.TileMode.CLAMP))
        }
        dimmedHosts[host] = count + 1
        onDispose {
            val remaining = dimmedHosts.getValue(host) - 1
            if (remaining > 0) dimmedHosts[host] = remaining
            else {
                dimmedHosts.remove(host)
                host.setRenderEffect(null)
            }
        }
    }
}

// A drag that scrolls a list belongs to that list through finger-up, even if
// it reaches the first row. Leave horizontal swipes and upward scroll alone.
private class SheetScroll : NestedScrollConnection {
    var travel = 0f
    var scrolled = false
    var canHide: () -> Boolean = { true }

    override fun onPostScroll(consumed: Offset, available: Offset, source: NestedScrollSource): Offset {
        if (source == NestedScrollSource.UserInput && consumed.y != 0f) scrolled = true
        return if (scrolled && available.y > 0f) Offset(0f, available.y) else Offset.Zero
    }

    override suspend fun onPostFling(consumed: Velocity, available: Velocity): Velocity =
        if (scrolled && available.y > 0f) Velocity(0f, available.y) else Velocity.Zero
}

private fun Modifier.trackPull(scroll: SheetScroll) = pointerInput(scroll) {
    // Observe without consuming. Measure the finger, since Material
    // can still be settling a previous drag when the next one starts.
    awaitEachGesture {
        val down = awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
        scroll.scrolled = false
        scroll.travel = 0f
        do {
            val change = awaitPointerEvent(PointerEventPass.Initial).changes
                .firstOrNull { it.id == down.id } ?: break
            scroll.travel += change.position.y - change.previousPosition.y
        } while (change.pressed)
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun DeckhandSheet(
    onDismissRequest: () -> Unit,
    topGap: Dp = 18.dp,
    content: @Composable () -> Unit,
) {
    BlurBehindDialog()
    val scroll = remember { SheetScroll() }
    val state = rememberModalBottomSheetState(
        skipPartiallyExpanded = true,
        confirmValueChange = { it != SheetValue.Hidden || scroll.canHide() },
    )
    val dismiss by rememberUpdatedState(onDismissRequest)
    val scope = rememberCoroutineScope()
    val safeTop = WindowInsets.statusBars.union(WindowInsets.displayCutout)
    val clearance = with(LocalDensity.current) { safeTop.getTop(this).toDp() } + topGap
    ModalBottomSheet(
        onDismissRequest = {
            dismiss()
            // A validation error, pending write or nested back step can keep
            // the editor mounted. Restore it only if it survived dismissal.
            scope.launch {
                withFrameNanos { }
                if (!state.isVisible) state.show()
            }
        },
        sheetState = state,
        modifier = Modifier.layout { measurable, constraints ->
            val sheet = measurable.measure(constraints)
            val expanded = (constraints.maxHeight - sheet.height).coerceAtLeast(0)
            val threshold = (sheet.height * .22f).coerceIn(80.dp.toPx(), 144.dp.toPx())
                .coerceAtMost(sheet.height * .6f)
            // Material consults this gate both when choosing a target and
            // when finishing its animation. Taps and Back start at rest.
            scroll.canHide = {
                val pull = state.requireOffset() - expanded
                pull <= 1f || pull >= threshold || (!scroll.scrolled && scroll.travel >= threshold)
            }
            layout(sheet.width, sheet.height) { sheet.place(0, 0) }
        },
        sheetMaxWidth = 640.dp,
        containerColor = MaterialTheme.colorScheme.surface,
        contentColor = Foreground,
        scrimColor = Color.Black.copy(alpha = .55f),
        shape = RoundedCornerShape(topStart = 24.dp, topEnd = 24.dp),
        dragHandle = {
            Box(Modifier.trackPull(scroll).padding(vertical = 11.dp).size(40.dp, 4.dp)
                .background(Foreground.copy(alpha = .32f), CircleShape))
        },
    ) {
        // Let short sheets wrap. The finite upper bound also gives lazy lists
        // and scrolling editors a viewport that shrinks with the keyboard.
        BoxWithConstraints(Modifier.fillMaxWidth().imePadding().trackPull(scroll).nestedScroll(scroll)) {
            Box(Modifier.fillMaxWidth().heightIn(max = (maxHeight - clearance).coerceAtLeast(0.dp)),
                contentAlignment = Alignment.TopCenter) { content() }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun SheetDialog(
    onDismissRequest: () -> Unit,
    confirmButton: (@Composable () -> Unit)? = null,
    dismissButton: (@Composable () -> Unit)? = null,
    title: (@Composable () -> Unit)? = null,
    text: (@Composable () -> Unit)? = null,
) {
    DeckhandSheet(onDismissRequest) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 18.dp).padding(bottom = 16.dp)) {
            if (title != null) {
                ProvideTextStyle(MaterialTheme.typography.headlineSmall, title)
                Spacer(Modifier.height(14.dp))
            }
            // Editors can supply lazy grids or their own scrollable column.
            // Keep their constraints finite so nested scrolling reaches the sheet.
            Box(Modifier.weight(1f, fill = false).fillMaxWidth()) {
                if (text != null) ProvideTextStyle(MaterialTheme.typography.bodyMedium, text)
            }
            if (confirmButton != null || dismissButton != null) FlowRow(
                modifier = Modifier.fillMaxWidth().padding(top = 12.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End),
            ) {
                dismissButton?.invoke()
                confirmButton?.invoke()
            }
        }
    }
}
