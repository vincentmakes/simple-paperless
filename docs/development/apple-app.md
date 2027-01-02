---
description: Build the Simple Paperless app for iPhone, iPad and Mac from the source, and run its tests against a simulated Paperless-ngx.
---

# App for iPhone, iPad and Mac

The folder [`apple/`](https://github.com/vincentmakes/simple-paperless/tree/main/apple) is an app that shows the web client in a window of its own
and connects to your Paperless-ngx server directly. You build it yourself, on a Mac.

## How it relates to the web client

The app contains the same web client that a browser shows, unchanged. What the container does for the browser, a part of the app does:
it signs in, asks Paperless-ngx as you, and passes files on. So no Simple Paperless container is needed for it, and the two do not know of each
other. They share nothing but what is in Paperless-ngx, such as saved views.

The app adds what a page cannot do: a document scanner on iPhone and iPad, and *Simple Paperless* in the share sheet, which uploads files
from other apps. It does not offer [single sign-on](../configuration/single-sign-on.md) and has none of the other
[settings](../configuration/settings.md) of the container.

## What you need

- A Mac with Xcode 16 or later
- [XcodeGen](https://github.com/yonaskolb/XcodeGen): `brew install xcodegen`
- Node.js 22 (22.22 or later), for the web client
- Python 3.11 or later, for the simulated Paperless-ngx and the tests

## Build and run

1. Install the dependencies, at the root of the repository. `make install` runs `npm ci` and prepares Python:

    ```bash
    make install
    ```

2. Copy the example for your signing team, and put in the ID of your team. Git ignores the copy:

    ```bash
    cp apple/Local.xcconfig.example apple/Local.xcconfig
    ```

3. Build the web client and write the Xcode project:

    ```bash
    make apple
    ```

4. Open `apple/SimplePaperless.xcodeproj`, choose the scheme `SimplePaperless` and a Mac, a simulator or your device, and run it.

Run `make apple` again after a change to the web client, after `git pull`, and when you have added a Swift file. Do not change the project in
Xcode: it is written anew each time, from `apple/project.yml`.

An identifier of an app belongs to one team. If yours cannot register `me.verdet.simplepaperless`, put identifiers of your own into
`PRODUCT_BUNDLE_IDENTIFIER` in `apple/project.yml`, without committing that, and run `make apple` again. The one of the share extension has to begin
with that of the app.

On the first start the app asks for the address at which you open Paperless-ngx in the browser. Plain `http://` works for an IP
address, a name that ends in `.local` or a name without a dot; everything else needs `https://`, with a certificate that the
device trusts.

## Try it with the simulated server

Start the simulated Paperless-ngx, and enter `http://127.0.0.1:8010` in the app on the Mac or in a simulator:

```bash
make dev-fake
```

Sign in as `demo` / `demo`.

## Tests

The packages `Gateway` and `Shell` hold everything that needs nothing from Apple. Their tests run on a Mac and on Linux:

```bash
make contract                          # records what the Python gateway answers
(cd apple/Gateway && swift test)
(cd apple/Shell && swift test)
```

The tests of the app itself run inside it, with `make dev-fake` in another terminal. In Xcode, choose *Product → Test*. From the command line, on
the Mac:

```bash
xcodebuild test -project apple/SimplePaperless.xcodeproj -scheme SimplePaperless -destination 'platform=macOS'
```

The scheme `SimplePaperlessUITests` has one test that signs in through the screens, in an iPhone simulator.

These tests keep the address and the session in memory. They never touch the keychain, so they leave the session of an app that you use alone.

## Without a team

| | Without a team |
| --- | --- |
| The tests of the two packages | Work |
| The tests of the app | Work, with the commands below |
| The app on an iPhone or iPad | Cannot be installed |
| The app on a Mac | Starts, but may not use the keychain, where it keeps the server and the session. It says *Simple Paperless is locked* and goes no further |

On the Mac, the app is then signed without a certificate:

```bash
xcodebuild test -project apple/SimplePaperless.xcodeproj -scheme SimplePaperless \
  -destination 'platform=macOS' CODE_SIGN_STYLE=Manual CODE_SIGN_IDENTITY=-
```

In a simulator it is not signed at all. Put in the name of one that `xcrun simctl list devices available` lists:

```bash
xcodebuild test -project apple/SimplePaperless.xcodeproj -scheme SimplePaperless \
  -destination 'platform=iOS Simulator,name=iPhone 16' CODE_SIGNING_ALLOWED=NO
```

## More

- [`apple/README.md`](https://github.com/vincentmakes/simple-paperless/blob/main/apple/README.md): what is in which folder
- [`dev/ARCHITECTURE.md`](https://github.com/vincentmakes/simple-paperless/blob/main/dev/ARCHITECTURE.md#the-app-for-iphone-ipad-and-mac): how the
  app differs from the container, and what it stores where
