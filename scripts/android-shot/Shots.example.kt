package com.dalilacom.app.ui

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.unit.dp
import com.dalilacom.app.ui.nav.HomeTab
import com.dalilacom.app.ui.nav.MainBar
import com.dalilacom.app.ui.store.*
import com.dalilacom.app.ui.theme.DalilacomTheme

@Composable
private fun Frame(dark: Boolean = false, content: @Composable () -> Unit) {
    val lang = LocalConfiguration.current.locales[0].language
    com.dalilacom.app.ui.i18n.AppStrings.language = lang
    DalilacomTheme(darkTheme = dark, rtl = lang == "ar" || lang == "ur") { Surface(Modifier.fillMaxSize()) { Column(Modifier.fillMaxWidth()) { content() } } }
}

@Composable
private fun Top(tab: HomeTab) {
    Spacer(Modifier.height(10.dp))
    StoreTop(emptyList(), 5, emptyList(), 20, {}, {}, {}, {}, {}, {})
    Spacer(Modifier.height(10.dp))
    MainBar(tab) {}
    StoreEmpty {}
}

@Composable
fun StoreTopShot() = Frame { Top(HomeTab.Store) }

@Composable
fun StoreTopDarkShot() = Frame(dark = true) { Top(HomeTab.Profile) }

@Composable
fun SlidesShot() = Frame {
    for (k in listOf("accounting", "hr", "responder", "map", "card")) Box(Modifier.padding(5.dp).fillMaxWidth().height(232.dp)) { PromoSlide(k) {} }
    Box(Modifier.padding(5.dp).fillMaxWidth().height(232.dp)) { InviteSlide {} }
}
