# DALILACOM release rules for R8 (code shrinking and obfuscation).
# Most libraries ship their own rules (Retrofit, OkHttp, kotlinx.serialization, Compose, Coil, Firebase);
# these cover what they leave out.

# Keep line numbers so Play's crash reports stay readable with the uploaded mapping file.
-keepattributes SourceFile,LineNumberTable,*Annotation*,Signature,InnerClasses,EnclosingMethod,Exceptions
-renamesourcefileattribute SourceFile

# Our network models and API interfaces: read and built by kotlinx.serialization and Retrofit at run time.
-keep class com.dalilacom.app.data.network.** { *; }
-keep @kotlinx.serialization.Serializable class com.dalilacom.app.** { *; }
-keepclassmembers class com.dalilacom.app.** {
    *** Companion;
    kotlinx.serialization.KSerializer serializer(...);
}

# Retrofit: suspend functions and generic return types.
-keep,allowobfuscation,allowshrinking interface retrofit2.Call
-keep,allowobfuscation,allowshrinking class retrofit2.Response
-keep,allowobfuscation,allowshrinking class kotlin.coroutines.Continuation

# osmdroid (map) and ZXing (barcode camera).
-keep class org.osmdroid.** { *; }
-dontwarn org.osmdroid.**
-keep class com.journeyapps.barcodescanner.** { *; }
-keep class com.google.zxing.** { *; }

# Tink (inside androidx.security) refers to annotations that are not shipped.
-dontwarn com.google.errorprone.annotations.**
-dontwarn javax.annotation.**
-dontwarn com.google.api.client.**
-dontwarn org.joda.time.**

# Firebase messaging service is named in the manifest; keep our service class.
-keep class com.dalilacom.app.**.*Service { *; }
