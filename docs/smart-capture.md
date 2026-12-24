# Smart Capture

[Try a message with two dates](https://ashwinraghavendra.github.io/kritado/sample.html#smart-capture) · [See the review screen](guide/tasks.md#review-a-booking-with-smart-capture)

The browser demo uses a sample message. To read text from a screenshot, install Kritado on a supported device.

Turn a message or screenshot into a task, journal entry or saved note. Kritado reads the image on your device without opening your inbox or calendar.

## Try it with a booking

1. Open **New task → Paste text** and paste “Studio visit on December 21, 2027 at 10:30 AM.” In the installed app, **Scan screenshot** opens the image picker. You can also share a screenshot from Photos or Gallery.
2. Choose **Task** and check the title. For an appointment, use **Plan for**. If two dates appear, select the appointment date. **Change date or time** lets you correct it manually.
3. Check the local time, time zone and the reminder under **Remind me**. If a matching task appears, review **Similar task** before deciding whether to update it or save another task.
4. Review **Text from image** or **Message**. For a scheduled task, select **Include text in notes** or **Attach original image** only if you want that material in the saved task.
5. Choose **Save task** to finish. To create a calendar event as well, first select **Review in Calendar after saving**. After saving the task, review and save the event in your calendar app.

For a clipping without a schedule, choose **Journal** or **Note**. A note is a journal entry with the tag `#saved-note`. Check the title and body before saving. The **Recognize fields in new task titles** setting under **Planning** applies only to typed titles. Smart Capture works even when this setting is off.

## What to expect when importing

In **New task**, you can enter a title, change the list and set dates, reminders or repeats. Choose **Templates**, **Scan screenshot**, **Paste text**, **Paste link** or **Open email or text** to start from existing material. Expand **Text recognition** to change how Kritado reads dates, repeats, lists and tags in titles. Canceling the file picker leaves your draft intact.

When you paste a message or share a screenshot, choose **Task**, **Journal** or **Note**. Only tasks have scheduling options. Switching between these choices keeps your draft and any date corrections.

- For a visit, meeting or delivery, choose **Plan for**. For a bill, deadline or renewal, choose **Due by**. Choose **No date** to leave a task unscheduled.
- If you enter a time more than 15 minutes away, Kritado suggests a reminder 15 minutes before the event. You can change it or choose **No reminder**. Leave the time blank for an all-day task.
- If Kritado finds a similar task, review it before saving. Choose **Save a separate task** to keep both. If there’s one match and you see **Update date and reminder**, choose it to reschedule the existing task. Kritado checks for changes again before saving.
- Screenshots and messages can contain personal details. For a scheduled task, choose what to include in the notes and whether to attach the screenshot. You can review a separate calendar event after saving the task.

## Choosing the right date

Kritado looks for appointment dates and deadlines in the message or image. It recognizes English month names, ISO dates and common numeric dates. It filters out likely screenshot filenames and tries to ignore the time in the status bar, email timestamps and receipt dates. Check the suggested title, date and time against the original message.

If the message includes several dates, check the weekday, month, year and local time for each option. For example, a rental confirmation may give both pickup and return dates. Choose the one you want to track. If a numeric date has two possible meanings, choose the correct month. Take extra care with dates in the past, dates without a year and relative dates such as “tomorrow.”

For a rescheduled appointment, look for the new date and check it against the previous one. If Kritado detects a cancellation, it leaves the task unscheduled.

Use **Change date or time** to correct a suggestion. If Kritado finds no date, choose **Plan for** or **Due by** and enter the date yourself. After a correction, check the reminder and any similar tasks again. Nothing is scheduled until you save.

## Using a screenshot

Choose **New task → Scan screenshot** or share a single JPEG, PNG or WebP image from another app. Android may ask before copying a large image or a file whose size the sender cannot report. Leave room for a private copy on this device.

Kritado scans a resized copy on your device. If the text is tiny or the scan fails, crop the screenshot around the event and date, paste the text or enter the details by hand. The Android app includes English text recognition. Windows and iOS use the text recognition available on the device.

If the screenshot omits the time zone, check the time against the device time zone shown in Kritado. For an ambiguous abbreviation such as CST, enter the correct local time. For a virtual appointment, verify the call details before including a meeting link. A second reminder from your calendar is optional.

Close the review to keep a local draft. Choose **Cancel** to discard it. **Attach original image** is optional. Shared images and large images chosen in the picker stay with the private draft until you save or discard it. For a smaller image from the picker, closing the review keeps the text only. If **Attach original image** is missing when you reopen a draft, scan the image again to include it.

## Verification

Use fictional messages and synthetic screenshots. Test repeated or ambiguous dates, missing time zones, daylight saving transitions, deadlines, past reminders, duplicate tasks, rescheduling and cancellations. Check narrow screens, large text, high contrast, keyboard navigation, saved drafts, screen reader labels, calendar export and optional attachments. Never use private correspondence in tests.

Check both the image picker and system sharing with small and large originals. Reopen a draft, save with and without **Attach original image**, then discard a fresh draft. Confirm that only the requested originals remain attached.
