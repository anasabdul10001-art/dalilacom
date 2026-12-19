# Pictures of the app's screens without a phone

Draws a Compose screen of the Android app to a PNG with Android Studio's own preview engine. It shows the look only: taps, the server and
anything loaded later are not tried.

1. Put the screens to draw in `android/app/src/debug/kotlin/com/dalilacom/app/ui/Shots.kt` (a debug-only file; `Shots.example.kt` here is a
   ready one). Each picture is a `@Composable fun` without parameters.
2. Run: `bash scripts/android-shot/shot.sh StoreTopShot,ar,1080,2160,480 SlidesShot,fr,1080,4400,480`
   (function, language, width and height in pixels, density: 480 for a phone, 240 for a tablet).
3. The pictures are in `%TEMP%\android-shot`, with `log.txt` beside them. Delete `Shots.kt` afterwards.
