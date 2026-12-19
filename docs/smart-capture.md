# Smart Capture

[Try a message with two dates](https://ashwinraghavendra.github.io/kritado/sample.html#smart-capture) · [See the review screen](guide/tasks.md#review-a-booking-with-smart-capture)

The browser example starts with the message text. Use a supported installed app to test extracting text from a screenshot.

Turn a message or screenshot into a task, journal entry or saved note. Kritado reads the image on your device. It needs no access to your inbox or calendar to find an appointment.

## Try it with a booking

1. Open **New task → Paste text** and paste “Studio visit on December 21, 2027 at 10:30 AM.” In the installed app, **Scan screenshot** opens the image picker. You can also share a screenshot from Photos or Gallery.
2. Choose **Task** and check the title. For an appointment, use **Plan for**. If two dates appear, select the appointment date. **Change date or time** lets you correct it manually.
3. Check the local time, time zone and **Remind me**. If a matching task appears, review **Similar task** before deciding whether to update it or save another task.
4. Review **Text from image** or **Message**. For a scheduled task, select **Include text in notes** or **Attach original image** only if you want that material in the saved task.
5. Choose **Save task**. To send a separate copy to your calendar app, select **Review in Calendar after saving** before saving. Review the event and complete the save in that app.

For a clipping without a schedule, choose **Journal** or **Note**. A note is a journal entry with the tag `#saved-note`. Check the title and body before saving. The title-recognition preference under Planning applies to typed task titles. You can use Smart Capture without turning it on.

## What to expect when importing

New task opens with the cursor in the title. The current list and planned day are immediately editable. Templates, screenshot scanning and pasting a message each take one action to open. More options holds less frequent actions and the title recognition control.

When reviewing an import, choose **Task**, **Journal** or **Note** directly. Only a task shows **No date**, **Plan for** and **Due by**. Switching destinations keeps the draft and any date correction. The save button names what it will save. Open and closed sections use the same trailing chevron, and longer lists of values use the device picker. Controls must remain usable with keyboard navigation, narrow windows, large text and high contrast.

1. Review the title, date, time, time zone and reminder before saving. Nothing is scheduled until you save. A time in the status bar, a message age and a signature address are not appointment details.
2. Recognize English month names, ISO dates and common numeric dates. Combine repeated mentions of the same date and time. Ask for a choice when several interpretations are possible. Review yearless, relative, past or uncertain times before saving. Allow manual correction even when recognition fails.
3. Put appointments, reservations, travel, deliveries and meetings on the planned day. Use a due date for bills, deadlines and renewals. Offer a 15-minute reminder before a timed appointment. Do not invent a time or duration for an all-day task.
4. Show a possible existing task before creating a duplicate. A reschedule may change only a matching, unfinished, non-repeating task after explicit selection. Keep unrelated details and never overwrite an intervening edit.
5. Keep the original image and message out of a scheduled task unless explicitly included. A screenshot may contain sensitive information. Shared drafts remain local until saved or discarded. Calendar export is a separate, optional review after saving in Kritado.
6. Keep ordinary text, journal entry, saved note, file and calendar import flows available. Canceling the picker must leave the editor intact. Failed recognition must still allow manual entry.

## Choosing the right date

Treat an image’s filename, screenshot labels and capture timestamps as file information. Never suggest them for the title or schedule. Keep original content available for review. Prefer meaningful text in the image to an automatically supplied caption. An email sent time or receipt date should never add a time to a deadline.

Identify each date's role before combining repeated mentions. Prefer an explicit booking, appointment or deadline to a standalone date. For a reschedule, suggest the new time and identify the previous one. A cancellation starts with no schedule. When two real choices compete, such as pickup and return, or a number can mean two different months, require a selection. Show options directly with a weekday, written month, year, local time if known, and a short explanation. Keep the original wording nearby when it helps. Never use a bare numeric date as the review label.

Changing a date must update the reminder and duplicate check. A manual correction must override the suggestion. Preserve edits across a draft and never attach a different time zone or reminder to an edited date because a suggestion moved in the list. For an uncertain date, past time or ambiguous time zone, ask for a deliberate choice. No setting or account is required.

## Using a screenshot

Choose **New task → Scan screenshot** or share one still JPEG, PNG or WebP from another app. Android may ask before copying a large image or a file whose size the sender cannot report. Leave room for a private copy on this device.

Kritado reads a scaled image on the device. For tiny text or an image the reader cannot open, crop around the event and date or paste the text instead. The date reader recognizes English. Android includes the English text reader. Windows and iOS use the system’s installed recognition features.

**Plan for** puts the task on your day. **Due by** marks a deadline. **No date** keeps a regular task. When no zone is printed, check that the time matches the device zone shown. For an ambiguous abbreviation such as CST, enter the correct local time. For a virtual appointment, verify the call details before including a meeting link. A second reminder from your calendar is optional.

Close the review to keep a local draft. Choose **Cancel** to discard it. **Attach original image** is optional. Shared images and large images chosen in the picker stay with the private draft until you save or discard it. For a smaller image from the picker, closing the review keeps the text only. If **Attach original image** is missing when you reopen a draft, scan the image again to include it.

## Verification

Use fictional messages and synthetic screenshots. Exercise repeated dates, several possible dates, missing zones, daylight-saving transitions, deadline intent, past reminders, duplicate handling, rescheduling and cancellation. Check mobile widths, saved drafts, screen reader labels, calendar handoff and opt-in attachments. Never use private correspondence in tests.

Check both the image picker and system sharing with small and large originals. Reopen a draft, save with and without **Attach original image**, then discard a fresh draft. Confirm that only the requested originals remain attached.
