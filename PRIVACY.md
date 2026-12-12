# Privacy

Life Launcher is designed as a local-first Windows desktop application.

## Data Stored Locally

The application may store launcher configuration, timer sessions, daily notes, configuration backups, and cached launcher icons or favicons under `%APPDATA%\life-launcher`.

Clip collections are stored in the instruction folders that the user registers, as a folder named `name.clips` (its `clips.json`, `clips.md`, and the saved images and videos in `media`), not under `%APPDATA%`. The PDFs made by "Copy for AI" are written to the user's temporary folder (`%TEMP%\Life Launcher\clips-pdf`) and removed after a day; they are only put on the clipboard and are not sent anywhere by the application.

An optional backup destination can also be selected by the user. Life Launcher does not upload these files to a Life Launcher account or server.

## Network Activity

Life Launcher does not include telemetry, analytics, advertising, crash reporting, cloud sync, or an automatic updater.

Network access occurs only in two cases: when the application retrieves a favicon for a URL that the user registers, and when the user imports an X post or a web article into a clip collection.

- Favicons are requested directly from the registered site's origin; no third-party favicon API is used. The fetch is bounded and rejects local or private network destinations.
- An X post is read from X's public embed endpoint (`cdn.syndication.twimg.com`), with its images and videos from X's media servers. An article is read from the site of the pasted link, with its main image. When X's embed endpoint gives only the first part of a long post, the app also reads that post's own public page on `x.com` (the page X shows to a reader who is not signed in) to take the whole text. The whole text of an X article is not fetched by the app: a bookmark in your own browser copies it from the page you have open, and you paste it in (the app then saves the article's pictures from X's media server); the same bookmark can copy a long post's text when the app could not read it. The application does not sign in to X and does not read browser cookies.
- Clip imports are bounded: only http and https, destinations are checked after name resolution and local or private network addresses are rejected, redirects are followed one at a time with the same checks (at most five), no proxy is used, and time and size limits apply.

The optional bookmarklet for collecting replies runs only inside the user's own browser: it copies the links shown on the page to the clipboard. The application does not control or read the browser.

Opening a registered web link starts the user's configured browser. Any subsequent browser network traffic is controlled by that browser and its settings.

## User Control

Users can inspect or remove local application data and can choose whether to configure backup and instruction folders. Uninstalling the executable does not necessarily remove the local data directory.