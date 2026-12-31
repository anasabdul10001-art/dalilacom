# Meta App Review: reviewer instructions, ready to paste (app Dalilacom, platform Website)

Prepared 2026-12-02. Source: `META_REVIEW_SUBMISSION_PHASE1.md` and `META_REVIEW_VIDEO_SCRIPT.md`.
Form location: developers.facebook.com, app Dalilacom, Review, App Review, Submit, Reviewer instructions.
Platform "Website" (https://dalilacom.com/) was added to the app on 2026-12-02; Android was left out on purpose
(every permission is used by the website and the server; the Android app only talks to our own server).

## Field: "Provide instructions for accessing the app" (instructions-web-2)

Replace the two values in angle brackets. The password goes only in the dashboard field "accesscode-web-1", never here.

```
DALILACOM (dalilacom.com) lets a business owner connect their own Facebook Page to an Auto-responder that answers
customers who write to the Page or comment on its posts. All use of Meta APIs happens on the website https://dalilacom.com/app/.

Facebook Login is integrated: the owner presses "Connect with a Facebook account (easiest)" in the Auto-responder, Channels tab.

How to test:
1. Set your browser language to English. Open https://dalilacom.com/app/ and sign in with the test account <test account email>
   (password in the field below). No payment or trial is needed: the account uses the free plan, which allows one connection and automatic replies with rules.
2. Open the "Auto-responder" section, then the "Channels" tab, and press "Connect with a Facebook account (easiest)".
   Log in with the Facebook test user <test user>, choose "Only current Pages", select the test Page "Dalilacom" and continue.
   The permission screen lists: pages_show_list, pages_read_engagement, pages_manage_metadata, pages_messaging, pages_read_user_content,
   pages_manage_engagement, business_management.
3. The next screen lists the Pages the person granted, including Pages owned through a business portfolio (business_management, read only).
   Press "Connect the page" under the Page name. The Page appears under "My connections" as Active.
4. Open "Rules" and add a rule: name "Price question", keyword "price", reply "Our prices start at 5 dollars.",
   private message "Hi {name}, we sent you the details here." Press "Add rule".
5. Press "Load my posts" in the same form to see the Page's recent posts (pages_read_engagement).
6. From a second Facebook test user, send the Page a Messenger message containing "price". The reply arrives in the same Messenger conversation (pages_messaging).
7. From the second test user, comment "price" under a post of the Page. The Page replies under the comment (pages_read_user_content, pages_manage_engagement)
   and sends one private reply in Messenger.
8. Open the "Inbox" tab to see the messages, the comment and the replies.
9. Optional: on the "Status" tab, list a word in "Hide comments that contain these words"; a comment with that word is hidden from the Page's comment list.
10. To disconnect, open "Channels" and press "Delete" under the connection. The Page is unsubscribed from our webhook and its conversations are deleted.

We write only to people who wrote or commented first. If the owner switches it on, one follow-up can be sent after an answer. The owner can also send one message to several customers who wrote to the account: only to those whose last message is less than 24 hours old and who did not opt out, and it always says how to stop such messages.
Privacy policy: https://dalilacom.com/privacy.html. Data deletion: https://dalilacom.com/data-deletion.html
```

## Other fields in the same step

| Field | Answer |
|---|---|
| Is Facebook Login integrated on this platform? | Yes |
| accesscode-web-1 (test credentials) | Test account email and password. The owner types them in the dashboard. |
| accesscode-web-2 (gift codes) | Leave empty: the app is free to open. |
| geo-web-5 (geographic limits) | Leave empty: no limits for the review. |
| documents-web-1 (supporting files) | Upload the screen recording (.mp4) once recorded. |

## Still needs the owner (nothing here can be done without their Facebook accounts)

- Test account email for dalilacom.com, and its password typed in the dashboard.
- The Facebook test user name for the merchant login and the second one (customer). The script uses Petar Michael (Tester role).
- The recording itself (steps in `META_REVIEW_VIDEO_SCRIPT.md`): needs the owner's logged-in Facebook sessions.
- `META_PUBLIC_ACCESS=true` on the live server during the review.
