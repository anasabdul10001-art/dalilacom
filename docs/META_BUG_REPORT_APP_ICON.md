# Meta bug report: the app icon cannot be saved

Published on the Developer Community Forum on 2026-11-28, with the owner's approval and without attachments:
https://developers.facebook.com/community/threads/1468479281309299/
The forum replaced the error number in the title with "[...]"; the body keeps it. The text below is the one prepared.

On 2026-11-28 the "Report a bug" form said support through it is unavailable for the product "Developer Tools > App
Dashboard > Basic/Advanced Settings" and pointed to the Developer Community Forum. A forum post is **public**, so the
business portfolio ID was taken out of the text. In the screenshot, hide the contact email, the other IDs and the account
picture.

## Follow-up (not posted)

On 2026-11-28 the same file on another app of the same account (Dalilacom Responder, in development) gave the same result:
the settings save request showed no error, and the image upload answered with error 1357032. This could be added to the
forum thread as a comment, after the owner approves it.

## Title

App icon upload fails with error 1357032 in App settings > Basic

## Description

I cannot save the app icon for my app. This blocks my App Review submission, because the dashboard says the submission is
ineligible while the app icon (1024 x 1024) is missing.

App name: Dalilacom
App ID: 2541640469676064
Business verification: Verified

## Steps to reproduce

1. Open App settings > Basic for the app.
2. Under "App icon", choose a 1024 x 1024 image.
3. In "Crop your app icon", press "Apply". The preview appears.
4. Press "Save changes".

## Expected result

The icon is saved.

## Actual result

A dialog appears: "Something Went Wrong. Please try refreshing the page or closing and re-opening your browser window."
After reloading the page the icon is still missing.

## Technical details

- The request that saves the settings, `/x/apps/2541640469676064/settings/basic/save/`, answers HTTP 200 and showed no
  error. A category change made on the same page was saved.
- The image request, `https://upload.facebook.com/ajax/image/upload/resource/` (query includes `type=120` and
  `lang=ar_AR`), answers HTTP 200, and its body contains error `1357032` with the summary "Something Went Wrong".
- In the captured request the file was `image/png`, 125,050 bytes, under the 5 MB limit.
- The failure repeated over several attempts and after reloading the page, and it also happened when I uploaded the file by
  hand.
- Browser: Google Chrome on Windows.

Please check why the upload service rejects this request, or tell me another way to set the app icon.

## Attach

- `brand-kit/logo/meta-app-icon-1024.png`
- A screenshot of the error dialog, taken when sending the report.
