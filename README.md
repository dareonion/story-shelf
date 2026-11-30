# Story Shelf

Story Shelf gives a child a picture shelf of stories to play on an iPad, including offline. The audio and pictures stay on the iPad that added them.

## Install and add stories

1. Open [Story Shelf](https://dareonion.github.io/story-shelf/) in Safari. Tap **Share → Add to Home Screen**, then **Add**.
2. Open the new Home Screen icon while online. Hold the small gear in the corner for **three seconds** to open the parent area. Add stories here. A Safari tab has a separate library.
3. Use **Audio and pictures** to choose several files together. Match each picture’s filename to its audio, for example `EP225 三隻小豬.m4a` and `EP225 三隻小豬.jpg`. Capitalization can differ. **All files** opens an unrestricted picker if Files hides something.
4. Each playable audio file gets a tile. Its name becomes the title, and its picture is cropped to a square. Without a picture, the tile shows a book. Use **Rename**, **Change picture**, or **Remove** in the parent area. The shelf holds up to 48 stories in the order you add them.
5. Check for **Ready offline**, then tap **Done**. Keep your original files because iPadOS may clear local storage when space is low.

Use podcast episodes saved from the podcast’s own website or feed, or audio you own. Downloads inside streaming services can’t be added.

## Listen from the shelf

Tap a picture to hear that story. The round play/pause button sits under the large picture. The curved arrow starts it over and keeps a paused story paused. Home returns to the same shelf page. When there are more than twelve stories, the arrows turn the page.

Leaving a story pauses it and saves the place. Its next tile tap resumes there. At the end, playback stops. Tap play to hear it again from the beginning. The app stays quiet when reopened. After a force-close, up to five seconds may need replaying.

## Try the pilot on an iPad

Hold the gear and choose **Open the iPad pilot test page**. Its plain controls use the same library. The playback method selected there also applies to the child’s shelf, initially **B · Seek**. Open the pilot again from the parent area after each cold launch in the steps below. The report includes filenames, device details and bookmarks, so use filenames you’re comfortable sharing.

1. Add a roughly 30-minute variable-bitrate MP3 and an AAC M4A. Try both pickers and note what Files lets you select. Add another copy with **Save new audio as → ArrayBuffer** to compare it with the default **Blob**.
2. When the corner of the page says **Ready offline**, disconnect Wi-Fi and any cellular connection. Close the app completely and reopen it from its icon. Check that both stories appear and a single tap produces audible sound.
3. Try **A · Fragment**, **B · Seek** and **C · Prepared**. Listen to a passage, tap **Where is it?**, pause, close and reopen. Tap the same story and listen for that passage. Use **Seed near end** to repeat the check near the last minute. Let the story finish. Check for silence, then tap again to hear the beginning. Try **From the start** while paused.
4. Add enough files to reach 12 prepared stories and about 0.3 GB. Switch repeatedly between the MP3 and M4A. Check for delays, overlapping sound or a reload. With a thirteenth story, tap **Prepare** and then tap its name. Reopen offline and check that the library and playback still work.
5. While playing, lock the iPad, switch apps, and force-close and reopen Story Shelf. Repeat inside and outside Guided Access. With **Pause when hidden** on, check for silence when leaving and returning, then tap to resume. After a forced close, the last five seconds may need replaying. Turn the setting off and note what iPadOS does on lock. Restore it when done.
6. Tap **Test a failed save…** and choose a playable file. Look for zero story and audio records in the result. Reopen the app and check that the old stories still play and the failed addition is absent. Note the storage usage, quota and persistence shown.
7. When an update is available online, leave the story playing and check that it keeps playing. Pause and tap **Update and reload**. Reopen both Story Shelf and Quiet Lines offline and check playback in each.
8. Tap **Copy report**. If the text is selected, choose **Copy**. Send the report to the person running the pilot with the iPad model and any differences you heard.

## License

MIT. The offline app includes the license and the Quiet Lines attribution. [LICENSE](LICENSE)
