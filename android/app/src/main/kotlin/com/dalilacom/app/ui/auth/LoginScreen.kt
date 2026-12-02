package com.dalilacom.app.ui.auth

import com.dalilacom.app.ui.common.AppButton
import com.dalilacom.app.ui.common.AppTextButton
import androidx.compose.ui.res.stringResource

import com.dalilacom.app.ui.common.Hint

import com.dalilacom.app.ui.i18n.AppStrings
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import com.dalilacom.app.R
import com.dalilacom.app.ui.ViewModelFactory
import com.dalilacom.app.ui.theme.BrandOrangeDeep
import com.dalilacom.app.ui.theme.BrandOrange

@Composable
fun LoginScreen(
    factory: ViewModelFactory,
    onLoginSuccess: () -> Unit,
    onNavigateToRegister: () -> Unit,
    onBrowseAsGuest: () -> Unit,
) {
    val viewModel: AuthViewModel = viewModel(factory = factory)
    val uiState by viewModel.uiState.collectAsState()

    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }

    LaunchedEffect(uiState) {
        if (uiState is AuthUiState.Success) onLoginSuccess()
    }

    Column(modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).imePadding()) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .background(Brush.verticalGradient(listOf(BrandOrangeDeep, BrandOrange)))
                .padding(top = 56.dp, bottom = 64.dp),
            contentAlignment = Alignment.Center,
        ) {
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                com.dalilacom.app.ui.common.BrandLogo(modifier = Modifier.width(170.dp), onColor = true)
                Spacer(Modifier.height(14.dp))
                Text(AppStrings.get(R.string.s_249b177e), style = MaterialTheme.typography.bodyMedium, color = Color.White.copy(alpha = 0.85f))
                Spacer(Modifier.height(14.dp))
                com.dalilacom.app.ui.common.LanguageChips(onColor = true)
            }
        }

        Surface(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp).padding(top = 0.dp),
            shape = RoundedCornerShape(24.dp),
            shadowElevation = 6.dp,
            color = MaterialTheme.colorScheme.surface,
        ) {
            Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(AppStrings.get(R.string.s_8c6117b6), style = MaterialTheme.typography.titleLarge)
                OutlinedTextField(
                    value = email,
                    onValueChange = { email = it },
                    label = { Text(AppStrings.get(R.string.s_cc6b3855)) },
                    singleLine = true,
                    shape = RoundedCornerShape(14.dp),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
                    modifier = Modifier.fillMaxWidth(),
                placeholder = { Hint(stringResource(R.string.ph_email)) },
            )
                com.dalilacom.app.ui.common.PasswordField(
                    value = password,
                    onValueChange = { password = it },
                    label = { Text(AppStrings.get(R.string.s_db4175ae)) },
                    shape = RoundedCornerShape(14.dp),
                    modifier = Modifier.fillMaxWidth(),
                )
                if (uiState is AuthUiState.Error) {
                    Text((uiState as AuthUiState.Error).message, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
                }
                if (uiState is AuthUiState.Loading) {
                    Box(Modifier.fillMaxWidth().height(52.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
                } else {
                    AppButton(
                        onClick = { viewModel.login(email.trim(), password) },
                        shape = RoundedCornerShape(14.dp),
                        modifier = Modifier.fillMaxWidth(),
                    ) { Text(AppStrings.get(R.string.s_c9cbc8b2), style = MaterialTheme.typography.titleSmall) }
                }
                SocialButtons(viewModel)
            }
        }

        Column(Modifier.fillMaxWidth().padding(16.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            var askForgot by remember { mutableStateOf(false) }
            var forgotEmail by remember { mutableStateOf("") }
            val forgotMessage by viewModel.forgotMessage.collectAsState()
            AppTextButton(onClick = { askForgot = true }) { Text(AppStrings.get(R.string.login_forgot)) }
            if (askForgot) {
                androidx.compose.material3.AlertDialog(
                    onDismissRequest = { askForgot = false; viewModel.clearForgotMessage() },
                    title = { Text(AppStrings.get(R.string.forgot_title)) },
                    text = {
                        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text(AppStrings.get(R.string.forgot_hint))
                            OutlinedTextField(forgotEmail, { forgotEmail = it }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email), modifier = Modifier.fillMaxWidth(), placeholder = { Hint(stringResource(R.string.ph_email)) })
                            forgotMessage?.let { Text(it, color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.bodySmall) }
                        }
                    },
                    confirmButton = { AppTextButton(onClick = { viewModel.forgotPassword(forgotEmail) }) { Text(AppStrings.get(R.string.forgot_send)) } },
                    dismissButton = { AppTextButton(onClick = { askForgot = false; viewModel.clearForgotMessage() }) { Text(AppStrings.get(R.string.account_cancel)) } },
                )
            }
            Spacer(Modifier.height(8.dp))
            com.dalilacom.app.ui.common.AuthFeatures()
            AppTextButton(onClick = onNavigateToRegister) { Text(AppStrings.get(R.string.s_60e251d0)) }
            AppTextButton(onClick = onBrowseAsGuest) { Text(AppStrings.get(R.string.s_d2cbe1d2), color = MaterialTheme.colorScheme.onSurfaceVariant) }
            Spacer(Modifier.height(8.dp))
            com.dalilacom.app.ui.common.FollowUsButton(Modifier.fillMaxWidth())
            com.dalilacom.app.ui.common.LegalLinks()
        }
    }
}
