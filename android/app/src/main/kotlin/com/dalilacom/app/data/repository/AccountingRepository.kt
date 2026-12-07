package com.dalilacom.app.data.repository

import com.dalilacom.app.ui.i18n.AppStrings
import com.dalilacom.app.R
import com.dalilacom.app.data.network.DataLabels
import com.dalilacom.app.data.network.AccountingEntryRequest
import com.dalilacom.app.data.network.AccountingProductDto
import com.dalilacom.app.data.network.AccountingProductRequest
import com.dalilacom.app.data.network.AccountingSellRequest
import com.dalilacom.app.data.network.AccountingStockRequest
import com.dalilacom.app.data.network.AccountingInvoiceConfirmRequest
import com.dalilacom.app.data.network.AccountingInvoiceDraftDto
import com.dalilacom.app.data.network.PlanCatalogDto
import com.dalilacom.app.data.network.BillingRequest
import com.dalilacom.app.data.network.BillingCheckoutDto
import com.dalilacom.app.data.network.ApiService
import com.dalilacom.app.data.network.safeApiCall
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody

class AccountingRepository(private val api: ApiService) {
    var requiresPlan: Boolean = false
        private set
    /** A staff member works on the owner's plan: the paywall flag is cleared until a call says otherwise. */
    fun clearPlanRequired() { requiresPlan = false }
    suspend fun summary() = safeApiCall { api.accountingSummary() }?.also { requiresPlan = it.code() == 402 }?.takeIf { it.isSuccessful }?.body()
    /** The service the app should open on: the OLDEST ACTIVE (not expired) subscription's service (the first section the person subscribed to), or null (no subscription -> the map). */
    suspend fun landingService(): String? {
        val list = safeApiCall { api.myBillingSubscriptions() }?.takeIf { it.isSuccessful }?.body() ?: return null
        val now = System.currentTimeMillis()
        return list.lastOrNull { sub ->
            sub.status == "ACTIVE" && sub.plan?.service in LANDING_SERVICES &&
                (sub.currentPeriodEnd == null || runCatching { java.time.Instant.parse(sub.currentPeriodEnd).toEpochMilli() > now }.getOrDefault(true))
        }?.plan?.service // the server lists newest first: the last match is the FIRST section subscribed to
    }
    private companion object { val LANDING_SERVICES = setOf("ACCOUNTING", "HR", "RESPONDER_BASIC", "RESPONDER_MERCHANT", "RESPONDER_CUSTOMER", "MERCHANT_ACCOUNT", "MEMBERSHIP") }
    suspend fun planCatalog(): PlanCatalogDto? = safeApiCall { api.planCatalog() }?.takeIf { it.isSuccessful }?.body()
    suspend fun checkout(planId: String, provider: String = "STRIPE"): Result<BillingCheckoutDto> {
        val response = safeApiCall { api.beginBillingCheckout(BillingRequest(planId, provider)) } ?: return Result.failure(Exception(AppStrings.get(R.string.s_89f995b3)))
        val body = response.body()
        return if (response.isSuccessful && body != null) Result.success(body) else Result.failure(Exception(AppStrings.get(R.string.s_f03c2218)))
    }
    /** The person's own subscriptions, newest first; null when they could not be read. */
    suspend fun mySubscriptions(): List<com.dalilacom.app.data.network.MySubscriptionDto>? = safeApiCall { api.myBillingSubscriptions() }?.takeIf { it.isSuccessful }?.body()
    suspend fun stopRenewal(id: String): Result<Unit> = resultMsg { api.cancelBillingSubscription(id) }
    suspend fun trial(planId: String): Result<Unit> = result { api.beginBillingTrial(BillingRequest(planId)) }
    suspend fun payOptions(planId: String): Result<com.dalilacom.app.data.network.PayOptionsDto> = bodyOf { api.planPayOptions(planId) }
    suspend fun payFromWallet(planId: String): Result<Unit> = resultMsg { api.payPlanFromWallet(BillingRequest(planId)) }
    suspend fun startBank(planId: String): Result<com.dalilacom.app.data.network.BankStartDto> = bodyOf { api.startBankTransfer(BillingRequest(planId)) }
    suspend fun submitBank(id: String, transferNumber: String, payerName: String?): Result<com.dalilacom.app.data.network.BankPaymentDto> =
        bodyOf { api.submitBankTransfer(id, com.dalilacom.app.data.network.BankSubmitRequest(transferNumber, payerName)) }
    suspend fun bankReceipt(id: String, bytes: ByteArray, mime: String): Result<Unit> = resultMsg { api.uploadBankReceipt(id, bytes.toRequestBody(mime.toMediaType())) }
    /** The body of a successful answer, or the server's own message on a refusal. */
    private suspend fun <T> bodyOf(call: suspend () -> retrofit2.Response<T>): Result<T> {
        val response = safeApiCall { call() } ?: return Result.failure(Exception(AppStrings.get(R.string.s_89f995b3)))
        val body = response.body()
        return if (response.isSuccessful && body != null) Result.success(body) else Result.failure(Exception(com.dalilacom.app.data.network.errorText(response, AppStrings.get(R.string.s_0a2edd30))))
    }
    suspend fun activateFree(planId: String): Result<Unit> = result { api.activateFreePlan(BillingRequest(planId)) }
    suspend fun products(query: String? = null): List<AccountingProductDto> = safeApiCall { api.accountingProducts(query) }?.takeIf { it.isSuccessful }?.body().orEmpty()
    suspend fun addProduct(body: AccountingProductRequest): Result<Unit> = result { api.addAccountingProduct(body) }
    suspend fun addEntry(body: AccountingEntryRequest): Result<Unit> = result { api.addAccountingEntry(body) }
    suspend fun editEntry(id: String, description: String, amountCents: Int): Result<Unit> = result { api.updateAccountingEntry(id, com.dalilacom.app.data.network.AccountingEntryEditRequest(description, amountCents)) }
    suspend fun deleteEntry(id: String): Result<Unit> = result { api.deleteAccountingEntry(id) }
    suspend fun deleteProduct(id: String): Result<Unit> = result { api.deleteAccountingProduct(id) }
    suspend fun sell(id: String, quantity: Int, payMethod: String = "CASH"): Result<Unit> = result { api.sellAccountingProduct(id, AccountingSellRequest(quantity, payMethod = payMethod)) }
    suspend fun returnSale(id: String, items: List<Pair<String, Int>>, method: String): Result<Unit> = returned { api.returnAccountingSale(id, com.dalilacom.app.data.network.AccountingReturnRequest(items.map { com.dalilacom.app.data.network.AccountingReturnItemRequest(it.first, it.second) }, method)) }
    suspend fun returnPurchase(id: String, items: List<Pair<String, Int>>, method: String): Result<Unit> = returned { api.returnAccountingPurchase(id, com.dalilacom.app.data.network.AccountingReturnRequest(items.map { com.dalilacom.app.data.network.AccountingReturnItemRequest(it.first, it.second) }, method)) }
    private suspend fun returned(call: suspend () -> retrofit2.Response<okhttp3.ResponseBody>): Result<Unit> {
        val response = safeApiCall { call() } ?: return Result.failure(Exception(AppStrings.get(R.string.s_89f995b3)))
        return if (response.isSuccessful) Result.success(Unit) else Result.failure(Exception(com.dalilacom.app.data.network.errorText(response, AppStrings.get(R.string.s_0a2edd30))))
    }
    suspend fun statements(from: String, to: String) = safeApiCall { api.accountingStatements(from, to) }?.takeIf { it.isSuccessful }?.body()
    suspend fun taxRates(): List<com.dalilacom.app.data.network.AccountingTaxRateDto> = safeApiCall { api.accountingTaxRates() }?.takeIf { it.isSuccessful }?.body().orEmpty()
    suspend fun settings() = safeApiCall { api.accountingSettings() }?.takeIf { it.isSuccessful }?.body()
    suspend fun taxReport(from: String, to: String) = safeApiCall { api.accountingTaxReport(from, to) }?.takeIf { it.isSuccessful }?.body()
    suspend fun addTaxRate(name: String, pct: Double): Result<Unit> = result { api.createAccountingTaxRate(com.dalilacom.app.data.network.AccountingTaxRateRequest(name, pct)) }
    suspend fun setTaxRateActive(id: String, active: Boolean): Result<Unit> = result { api.patchAccountingTaxRate(id, com.dalilacom.app.data.network.AccountingTaxRatePatch(active)) }
    suspend fun saveSettings(s: com.dalilacom.app.data.network.AccountingSettingsDto): Result<Unit> = result { api.saveAccountingSettings(s) }
    suspend fun setProductTax(id: String, rateId: String?): Result<Unit> = result { api.setAccountingProductTax(id, com.dalilacom.app.data.network.AccountingProductTaxPatch(rateId)) }
    suspend fun recurring(): List<com.dalilacom.app.data.network.AccountingRecurringDto> = safeApiCall { api.accountingRecurring() }?.takeIf { it.isSuccessful }?.body().orEmpty()
    suspend fun addRecurring(body: com.dalilacom.app.data.network.AccountingRecurringRequest): Result<Unit> = result { api.createAccountingRecurring(body) }
    suspend fun patchRecurring(id: String, active: Boolean? = null, amountCents: Long? = null): Result<Unit> = result { api.patchAccountingRecurring(id, com.dalilacom.app.data.network.AccountingRecurringPatch(active, amountCents)) }
    suspend fun deleteRecurring(id: String): Result<Unit> = result { api.deleteAccountingRecurring(id) }
    suspend fun purchases(): List<com.dalilacom.app.data.network.AccountingPurchaseDto> = safeApiCall { api.accountingPurchases() }?.takeIf { it.isSuccessful }?.body().orEmpty()
    suspend fun createPurchase(body: com.dalilacom.app.data.network.AccountingPurchaseRequest): Result<com.dalilacom.app.data.network.AccountingPurchaseDto> {
        val response = safeApiCall { api.createAccountingPurchase(body) } ?: return Result.failure(Exception(AppStrings.get(R.string.s_89f995b3)))
        // a success with no body: kept on the phone, sent when the connection is back (the number comes from the server then)
        val purchase = response.body() ?: if (response.isSuccessful) com.dalilacom.app.data.network.AccountingPurchaseDto() else null
        return if (response.isSuccessful && purchase != null) Result.success(purchase) else Result.failure(Exception(com.dalilacom.app.data.network.errorText(response, AppStrings.get(R.string.s_0a2edd30))))
    }
    suspend fun parties() = safeApiCall { api.accountingParties() }?.takeIf { it.isSuccessful }?.body()
    suspend fun party(id: String) = safeApiCall { api.accountingParty(id) }?.takeIf { it.isSuccessful }?.body()
    suspend fun addParty(kind: String, name: String): Result<Unit> = result { api.createAccountingParty(com.dalilacom.app.data.network.AccountingPartyRequest(kind, name)) }
    suspend fun payParty(id: String, amountCents: Long, currency: String, payMethod: String): Result<Unit> = result { api.payAccountingParty(id, com.dalilacom.app.data.network.AccountingPartyPaymentRequest(amountCents, currency, payMethod)) }
    suspend fun chargeParty(id: String, amountCents: Long, currency: String, book: Boolean): Result<Unit> = result { api.chargeAccountingParty(id, com.dalilacom.app.data.network.AccountingPartyChargeRequest(amountCents, currency, book)) }
    suspend fun report(from: String, to: String, groupBy: String = "day") = safeApiCall { api.accountingReport(from, to, groupBy) }?.takeIf { it.isSuccessful }?.body()
    suspend fun lowStock() = safeApiCall { api.accountingLowStock() }?.takeIf { it.isSuccessful }?.body()
    suspend fun movements(id: String) = safeApiCall { api.accountingMovements(id) }?.takeIf { it.isSuccessful }?.body().orEmpty()
    suspend fun countStock(items: List<Pair<String, Int>>): Result<com.dalilacom.app.data.network.AccountingCountResultDto> {
        val response = safeApiCall { api.accountingStockCount(com.dalilacom.app.data.network.AccountingCountRequest(items.map { com.dalilacom.app.data.network.AccountingCountItemRequest(it.first, it.second) })) } ?: return Result.failure(Exception(AppStrings.get(R.string.s_89f995b3)))
        val body = response.body()
        return if (response.isSuccessful && body != null) Result.success(body) else Result.failure(Exception(AppStrings.get(R.string.s_0a2edd30)))
    }
    suspend fun setBarcode(id: String, code: String): Result<Unit> = resultMsg { api.setAccountingProductBarcode(id, com.dalilacom.app.data.network.AccountingBarcodePatch(code)) }
    suspend fun setMin(id: String, value: Int): Result<Unit> = result { api.setAccountingProductMin(id, com.dalilacom.app.data.network.AccountingMinRequest(value)) }
    suspend fun sales(): List<com.dalilacom.app.data.network.AccountingSaleDto> = safeApiCall { api.accountingSales() }?.takeIf { it.isSuccessful }?.body().orEmpty()
    suspend fun createSale(body: com.dalilacom.app.data.network.AccountingSaleRequest): Result<com.dalilacom.app.data.network.AccountingSaleDto> {
        val response = safeApiCall { api.createAccountingSale(body) } ?: return Result.failure(Exception(AppStrings.get(R.string.s_89f995b3)))
        // a success with no body: kept on the phone, sent when the connection is back (the invoice number comes from the server then)
        val sale = response.body() ?: if (response.isSuccessful) com.dalilacom.app.data.network.AccountingSaleDto() else null
        return if (response.isSuccessful && sale != null) Result.success(sale) else Result.failure(Exception(com.dalilacom.app.data.network.errorText(response, AppStrings.get(R.string.s_0a2edd30))))
    }
    suspend fun cash(day: String, currency: String) = safeApiCall { api.accountingCash(day, currency) }?.takeIf { it.isSuccessful }?.body()
    suspend fun closeCash(day: String, currency: String, countedCents: Long): Result<Unit> = result { api.closeAccountingCash(com.dalilacom.app.data.network.AccountingCashCloseRequest(day, currency, countedCents)) }
    suspend fun reopenCash(day: String, currency: String): Result<Unit> = result { api.reopenAccountingCash(day, currency) }
    suspend fun setCashOpening(day: String, currency: String, openingCents: Long): Result<Unit> = result { api.setAccountingCashOpening(com.dalilacom.app.data.network.AccountingCashOpeningRequest(day, currency, openingCents)) }
    suspend fun stock(id: String, action: String, quantity: Int, unitCostCents: Int? = null): Result<Unit> = result { api.changeAccountingStock(id, AccountingStockRequest(action, quantity, unitCostCents = unitCostCents, note = DataLabels.NOTE_MANUAL_ENTRY)) }
    suspend fun scanInvoice(bytes: ByteArray, mime: String): Result<AccountingInvoiceDraftDto> {
        val response = safeApiCall { api.scanAccountingInvoice(bytes.toRequestBody(mime.toMediaType())) }
            ?: return Result.failure(Exception(AppStrings.get(R.string.s_89f995b3)))
        val draft = response.body()
        return if (response.isSuccessful && draft != null) Result.success(draft) else Result.failure(Exception(AppStrings.get(R.string.s_f1f017e4)))
    }
    suspend fun confirmInvoice(id: String, description: String, amountCents: Int, currency: String): Result<Unit> = result {
        api.confirmAccountingInvoice(id, AccountingInvoiceConfirmRequest(description = description, amountCents = amountCents, currency = currency))
    }

    suspend fun locations(): List<com.dalilacom.app.data.network.AccountingLocationDto> = safeApiCall { api.accountingLocations() }?.takeIf { it.isSuccessful }?.body().orEmpty()
    suspend fun stockOverview(): List<com.dalilacom.app.data.network.AccountingOverviewRowDto> = safeApiCall { api.accountingStockOverview() }?.takeIf { it.isSuccessful }?.body().orEmpty()
    suspend fun createLocation(name: String, kind: String): Result<Unit> = resultMsg { api.createAccountingLocation(com.dalilacom.app.data.network.AccountingLocationRequest(name, kind)) }
    suspend fun setLocationActive(id: String, active: Boolean): Result<Unit> = resultMsg { api.patchAccountingLocation(id, com.dalilacom.app.data.network.AccountingLocationPatch(active)) }
    suspend fun settlement(id: String): com.dalilacom.app.data.network.SettlementDto? = safeApiCall { api.accountingSettlement(id) }?.takeIf { it.isSuccessful }?.body()
    suspend fun handover(id: String, currency: String, amountCents: Long): Result<Unit> = resultMsg { api.accountingHandover(id, com.dalilacom.app.data.network.HandoverRequest(currency, amountCents)) }
    suspend fun sellerReport(from: String?, to: String?): com.dalilacom.app.data.network.SellerReportDto? = safeApiCall { api.accountingSellerReport(from, to) }?.takeIf { it.isSuccessful }?.body()
    suspend fun deleteLocation(id: String): Result<Unit> = resultMsg { api.deleteAccountingLocation(id) }
    suspend fun unlinkStore(productId: String): Result<Unit> = resultMsg { api.unlinkAccountingStore(productId, mapOf("returnUnits" to true)) }
    suspend fun setStoreShare(productId: String, storeProductId: String, quantity: Int): Result<Unit> = resultMsg { api.setAccountingStoreShare(productId, com.dalilacom.app.data.network.AccountingStoreShareRequest(storeProductId, quantity)) }
    suspend fun giveStock(id: String, productId: String, quantity: Int): Result<Unit> = resultMsg { api.giveAccountingStock(id, com.dalilacom.app.data.network.AccountingMoveRequest(productId, quantity)) }
    suspend fun returnStock(id: String, productId: String, quantity: Int): Result<Unit> = resultMsg { api.returnAccountingStock(id, com.dalilacom.app.data.network.AccountingMoveRequest(productId, quantity)) }
    /** Like result(), but a refusal carries the server's own message. */
    private suspend fun resultMsg(call: suspend () -> retrofit2.Response<*>): Result<Unit> {
        val response = safeApiCall { call() } ?: return Result.failure(Exception(AppStrings.get(R.string.s_89f995b3)))
        return if (response.isSuccessful) Result.success(Unit) else Result.failure(Exception(com.dalilacom.app.data.network.errorText(response, AppStrings.get(R.string.s_0a2edd30))))
    }
    private suspend fun result(call: suspend () -> retrofit2.Response<*>): Result<Unit> {
        val response = safeApiCall { call() } ?: return Result.failure(Exception(AppStrings.get(R.string.s_89f995b3)))
        return if (response.isSuccessful) Result.success(Unit) else Result.failure(Exception(AppStrings.get(R.string.s_0a2edd30)))
    }
}
