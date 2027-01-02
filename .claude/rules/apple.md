---
paths:
  - "apple/**"
  - "frontend/src/lib/nativeShell.ts"
  - "frontend/src/lib/multipart.ts"
  - "backend/tests/contract.py"
---

# The app for iPhone, iPad and Mac

> Loaded when you touch `apple/`, the client's side of the bridge or the recorder of the contract. Reference tables (addresses,
> messages, what is stored where) are in `dev/ARCHITECTURE.md`; how to build it on a Mac is in `docs/development/apple-app.md`.

**The app is the built web client, unchanged, in one web view at `app://simple-paperless/`.** A scheme handler answers every
request of the page: `/api/v1/*` from a gateway written in Swift, in the same process, and everything else from the files of
the client in the bundle. Nothing of Simple Paperless is hosted anywhere; the app talks to the user's Paperless-ngx only.

| Path in `apple/` | Contents |
| --- | --- |
| `Gateway/` | Swift package: what `backend/app` does. Foundation only. Its own `README.md` says how to add a route |
| `Shell/` | Swift package: everything around the web view that needs nothing from Apple, such as the router, the static files, the check of an address, the queue of the share extension |
| `Common/` | What app and extension are both compiled from: the keychain, the log, the entitlements for iOS |
| `App/` | The app: web view, native screens, scanner, downloads |
| `Share/` | The share extension |
| `Tests/`, `UITests/` | Tests that run inside the app, and one through its screens |
| `contract/` | The format of the recorded cases; the cases themselves are generated |
| `scripts/` | `copy-client.sh` (a build phase) and `write-version.sh` |
| `project.yml` | The Xcode project, for XcodeGen |

- **Whatever needs nothing from Apple goes into `apple/Shell` or `apple/Gateway`.** Only these two are compiled and tested on Linux,
  where most sessions run. Code in `App/`, `Share/` and `Common/` is compiled on a Mac and nowhere else, so keep it to calls of the
  system and put each decision into `Shell/`, with its test.
- **The client is never changed for the app**, except through `frontend/src/lib/nativeShell.ts` (see "The bridge" and
  "Uploads of the page"). A copy or a patch of it would be a second client to look after.

## Two gateways, one contract

**The Python gateway is the reference.** `make contract` runs `backend/tests/api/` and records each test as a case: what the
browser sent and got, and what went to Paperless-ngx meanwhile. `ContractTests` replays the cases against the Swift gateway,
which has to send the same requests and give the same answers.

- **A change of behaviour in `backend/app` is ported to `apple/Gateway` in the same pull request.** It begins in Python, with its
  test. Otherwise the job *Apple gateway* fails, which runs for every change in `backend/`. If a case fails, the Swift code is
  wrong, not the case.
- **The cases are generated, not committed** (`apple/contract/cases/` is in `.gitignore`): two sources could disagree. Run `make contract`
  again after every change in `backend/`, or the tests replay the old behaviour. Without cases they fail (`thereAreCases`).
- **A Python test that uses `monkeypatch` or replaces something in the running gateway is recorded but not replayed** (flag `partial`):
  no other gateway can repeat it. What it checks needs a Swift test of its own.
- **Four lists leave something out, and none is ever widened to get green.** An exclusion is for what the app has not got on
  purpose, or for a recording that nobody could repeat, never for a case that fails. Each entry has its reason:

| List | Where | For |
| --- | --- | --- |
| `EXCLUDED` | `backend/tests/contract.py` | Tests that leave no case, because the app lacks what they are about |
| `flagsNotReplayed` | `Contract.swift` in `apple/Gateway/Tests/GatewayTests/Harness/` | Kinds of cases that do not say everything |
| `notReplayable` | the same | Single tests whose recording depends on how it was recorded; names the Swift test that takes their place |
| `ignoredSettings` | the same | Settings of Python without a meaning in the app |

- `theListsFitTheCases` fails for an entry of `notReplayable` that fits no case, and for an unknown flag. A case with a setting that is neither
  mapped in `Contract.configuration` nor ignored fails, so that somebody decides about a new setting. Nothing checks
  `EXCLUDED`: an entry there makes tests vanish without a word. The recorder itself is tested in `backend/tests/test_contract.py`.

### What the Swift gateway lacks or does differently on purpose

- **The session is what a `SessionStore` holds**: no cookie, no encryption of its own, no age. An answer `not_authenticated` clears it, but
  only if it is still the same session (`aRevokedTokenEndsTheSession`, `aLateAnswerDoesNotEndANewerSession`). A store that cannot be
  read throws; `nil` would sign somebody out because the keychain is locked (`aStoreThatFailsIsAnErrorAndNobodyIsSignedOut`).
- **No check of the `Origin`, but `X-Requested-With` is needed as in Python**
  (`everyRouteThatNeedsASessionOrTheCustomHeaderRefusesWithout`). No page of another origin is ever in this web view; the header is a
  second line.
- **No rate limit**: the app has one user, who has no reason to guess their own password.
- **No forwarded headers, and no static files**: there is no proxy in front, and `StaticFiles` in `apple/Shell` serves the client.
- **No single sign-on.** `GET /auth/sso` answers that there is no provider, so the client shows no button
  (`singleSignOnIsSwitchedOff`).
- **The settings are fixed**, the defaults of `Configuration`. The app passes the address and the version, nothing else.
- **The security headers and the CSP are those of Python, without `Strict-Transport-Security` and `Cross-Origin-Opener-Policy`**: the
  app's scheme has no TLS of its own, and nobody else opens its window. Nor is there a `Vary: Cookie` or `Clear-Site-Data`. Never
  loosen the policy on one side only: the replay compares it.
- **Files and calls have a `URLSession` each**, with six connections, in place of the file slots. The reason is the same: downloads
  that nobody reads must not keep a call from its connection (`filesThatNobodyReadsLeaveConnectionsForCalls`).
- **The proxy settings of the system apply**, while Python ignores those of its environment: on a device they are set by its
  owner, or for them.

Small differences that no case shows are listed in `apple/Gateway/README.md`. Add one there when you find it.

### Talking to Paperless-ngx

**Every rule under "Talking to Paperless-ngx", "Errors" and "Files" in `.claude/rules/gateway.md` holds here too**, except for the
file slots and the dropping of a browser that does not read. Where they live, in `apple/Gateway/Sources/Gateway/`:

| Rule | Where | Besides the contract, enforced by |
| --- | --- | --- |
| The user's own token in every request | `PaperlessClient.send`; a route gets its client from `.signedIn` and in no other way | `everyRouteThatNeedsASessionOrTheCustomHeaderRefusesWithout` |
| Paths written out in one place | The extensions `Paperless/PaperlessClient+….swift`. `UpstreamPath` takes ids and constants; a text from a request does not compile | the compiler |
| No redirect is followed | `Transport/URLSessionTransport.swift` | `aRedirectIsTheAnswer` |
| A 401 is the answer, and the request went out once. Its body is lost where Apple's `URLSession` takes the `WWW-Authenticate` for a question for a password, so never rely on it, whatever the header says | the same | `aQuestionForAPasswordIsTheAnswer` |
| What is not HTTP is a failure, also where `URLSession` takes it for HTTP/0.9 and makes up headers | the same | `aConnectionThatBreaks`, `anAnswerThatIsNoHTTPIsNoSuccess`, `whatTheSystemMakesOfNoHTTP` |
| No cookies, stored credentials or cache | the same | `nothingIsRememberedFromOneRequestToTheNext`, `noStoredPasswordIsSent` |
| Lists ask for the fields of a row only | `rowFields` in `PaperlessClient+Documents.swift` | |
| `next` is never followed | `listItems` in `PaperlessClient+Collections.swift` | |
| Oldest server, API version | `minServerVersion` in `PaperlessClient+Session.swift`, `apiVersion` in `PaperlessClient.swift` | |
| Settings are read immediately before they are written, and go back whole | `PaperlessClient+SavedViews.swift`, `ViewDisplays.swift` | `theSettingsGoBackByteByByte`, `settingsThatCannotBeKeptAreNotWritten` |
| Errors are mapped in one place | `UpstreamErrors.swift` | `UpstreamErrorTests` |
| Inline is an allow-list | `inlineExtensions` in `FileProxy.swift` | |
| The upstream answer is released on every path | `BodyStream.swift`, `FileProxy.swift` | `upstreamIsReleasedWhenTheReaderGoesAway`, `anAnswerWithoutAFileIsReleasedAtOnce` |

- **`URLSession` adds the languages of the device by itself**, and Paperless-ngx would translate its errors, of which the gateway has to
  understand some. So `Accept-Language: *` is sent.
- **An upload is never in memory as a whole.** The form of the page is read through a mapped file, and the one for Paperless-ngx is
  written to a file (`aFileOnDiskArrivesWholeAndNothingIsLeft`).

## Security of the shell

### The server

- **The address is typed on a native screen, and the page can never set it.** No message of the bridge takes an address,
  and none may be added: an address that the page could choose would turn the gateway into a way into the network the device is
  in. `ServerScreen` → `ServerAddress` → `ServerProbe` → `AppModel.use` is the only way (`testItRefusesWhatItDoesNotKnow`,
  `everythingElseIsNone`). The variable `SIMPLE_PAPERLESS_TEST_SERVER` exists in debug builds only.
- **`ServerAddress` decides what an address is** (`becomesRegular`, `isRefused`). The host is shown in ASCII, `xn--…` as it is,
  so that one name cannot pass for another.
- **Plain http only for an IP address, a `.local` name or a name without a dot.** Elsewhere the password would cross the internet
  in clear. App Transport Security has the same rule (`NSAllowsLocalNetworking` in both `Info.plist`), but would only make the request fail
  without a reason. Never add `NSAllowsArbitraryLoads`.
- **`ServerProbe` asks before an address is stored, without a token**, since whoever answers has not been trusted yet
  (`asksOnceAndWithoutAToken`). It follows no redirect: another address of the same server is offered, and the user decides
  (`anotherAddressOfTheServerIsOffered`, `anAddressThatIsNoServerIsNotOffered`). Paperless-ngx is what answers with a JSON object,
  a 401 included (`jsonIsPaperless`, `otherBodiesAreNot`). A 401 in JSON with a `WWW-Authenticate` may also be empty, because the
  transport loses its body where Apple's `URLSession` takes the header for a question for a password: without this, such a server could
  not be added there (`aQuestionForAPasswordNeedsNoBody`, `otherQuestionsForAPasswordAreNot`). The value of the header is not
  compared, since Paperless-ngx has changed it before (`Basic realm="api"`, since 2.20.12 `Token`).
- **Another server ends the session and removes everything the page has stored**, which belongs to a user of the server before
  (`testAnotherServerStartsWithNothingOfTheOneBefore`). The old `ServerSessions` is retired first: a sign-in that is still under
  way could otherwise store its token after that (`aRetiredStoreTakesNothingAnyMore`).

### The token and the keychain

- **The token never gets to the web view**, nor into an answer, a log line or a message of the bridge
  (`testSigningInNeverShowsTheTokenToThePage`, `nothingSecretIsLogged`). A script in the page could read it there.
- **A session is stored under the address that issued it**: the address is the account of the keychain item (`KeychainSessions`). So a token
  is never read for another server. Clearing removes the sessions of every address.
- **The items are for this device only and readable from the first unlock on**
  (`kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`, not synchronised): a token must not travel in a backup to another device. An error
  of the keychain is not "nobody is signed in": the app then shows "Simple Paperless is locked" and tries again when it comes to the front.
- **App and extension share one keychain group**, or the extension could not see the session. It is written in three entitlements
  and in `Project.xcconfig`, and both `Info.plist` hand it to the code (`bothProgramsHaveTheSameKeychainGroup`).
- **A build without a team names no group** (`KeychainGroup`). The team in front of the name comes from the signature; what is left without it
  is nobody's group, and asking for it is an error (`onlyAGroupWithATeam`). On a Mac such a build is also given other entitlements
  (`Mac-unsigned.entitlements`), because the system would not start it with the right to a group.
- **No test touches the keychain** (`Launch.dependencies` gives `MemoryServerStore` and `MemorySessionStore`): an app that is signed ad hoc, as on
  a runner, may not use it, and on a desk it holds somebody's real session. So nothing tests `KeychainStore`; try a change to it by hand.

### The web view

- **It loads the app's own origin and nothing else** (`NavigationPolicy`). `http`, `https` and `mailto` links open in the system's browser or mail
  program, and every other scheme is refused: it could run a script, show a local file or open another app
  (`elsewhere`, `everythingElseIsRefused`, `testALinkToAnotherSiteLeavesThePageAlone`).
- **There are no new windows.** `createWebViewWith` returns `nil`; a page of the client for a new window is opened in the one there is.
- **The address of a download is fetched by the app** (`Downloads`) and goes to the share sheet or a save panel, because a web view has nowhere to
  put a file (`downloads`).
- **The files of the client carry the gateway's security headers, CSP included** (`SecurityHeaders`, used by `StaticFiles`): the page holds a
  signed-in user here as well (`everyAnswerHasTheSecurityHeaders`, `testTheContentSecurityPolicyHolds`).
- **No service worker, registration script or manifest**, neither in the bundle (`copy-client.sh`) nor served (`StaticFiles`): the app is
  installed already, and its files come from the bundle (`whatInstallsAWebAppIsNotThere`, `testThePageLoadsFromTheSchemeOfTheApp`).
- **A new kind of file in the client needs its line in `ContentTypes`**, or `nosniff` makes the web view refuse it. `BuiltClientTests` notices, but
  is skipped where `frontend/dist` does not exist, as in *Apple gateway*. *Apple app* builds the client first and sets
  `REQUIRE_BUILT_CLIENT=1`, with which a missing client fails. Run `npm run build` in `frontend/` before `swift test` after a
  change to the build.
- **When the session ends, the web view's cache is removed** (`forgetCachedFiles`), in place of `Clear-Site-Data`: thumbnails and files
  would stay otherwise. Nothing tests this.

`SchemeHandler` can end the whole app, so read its head before you change it:

- **A call on a task that WebKit has stopped raises an exception of Objective-C**, which Swift cannot catch. Only its `Delivery` holds a task and
  lets go of it when it is stopped; ask for it again after every `await` (`testEndingARequestEarlyIsHarmless`).
- **A failure is an answer with a status**, never a failed task: to `XMLHttpRequest` that one has the status 0, and the client would
  speak of the connection (`testPlainBytesArriveWholeAndLeaveNoFile`).

### Logs and files

- **The log has method, path, status and the type of an error, nothing else** (`GatewayLogEvent`, `LogLine`, `SystemLog`). The cases of the
  event have no place for more. Outside of a request use `SystemLog.report`, which takes the type: the text of an error
  may quote an address or a file name (`itSaysWhatTheEventHas`, `nothingSecretIsLogged`).
- **Everything the app writes for a moment is below the root of `TemporaryFiles`**: bodies of requests, those that are staged
  (`outbox`), forms of uploads (`uploads()`, which the gateway gets as its `temporaryDirectory`), downloads and scans. They are somebody's documents. Each is deleted when it
  has served, and `AppModel` empties the folder at the start, for what a crash has left (`theStartOfTheAppClearsUp`,
  `theFormsOfUploadsGoWithTheRest`). Never write into the temporary folder of the system directly: nobody would clear
  it. The extension has its `ShareFolder` for this.

## The bridge

The page reaches the app through one WebKit message handler, `simplePaperless`. `ShellMessage` and `ShellReply` in
`apple/Shell/Sources/Shell/ShellMessages.swift` are the one side, `frontend/src/lib/nativeShell.ts` is the other.

| Message | Answer |
| --- | --- |
| `{ type: "capabilities" }` | `{ scan: boolean }` |
| `{ type: "scan" }` | `{ file: { id, name, type, size } }`, or `{ file: null }` when the user has cancelled |

- **`nativeShell.ts` is the only file of the client that knows the bridge.** Everything else asks `isNativeShell()` or
  `useNativeCapabilities()`. In a browser there is no handler, and all of it says no (`nativeShell.test.ts`).
- **A file comes at a one-time address, `/shell/inbox/<id>`**, not through the message, which would hold it in memory several times. The id is 192
  random bits, so that no script can guess it, and the client takes only `^[A-Za-z0-9_-]{1,64}$`, since it becomes part of a
  path (`idsFitThePatternOfThePageAndDiffer`). The file is deleted once it was fetched, after ten minutes, at sign-out and with another server
  (`aFileIsHandedOutOnce`, `afterTenMinutesItIsGone`, `everythingCanBeForgotten`).
- **Only the main frame of the app's own origin is answered** (`Bridge`, `theFrameOfAMessage`), and only a message that is exactly one of the known
  ones: one key more is refused (`everythingElseIsNone`).
- **`ShellMessagesTests` compares the name, the addresses of inbox and outbox and the header on both sides** (`theNameIsTheOneOfThePage`),
  so a change of `nativeShell.ts` runs *Apple gateway*. Keep these names in that file, and out of `client.ts`.
- **A new message needs both sides and a test on both**: `ShellMessagesTests` and `nativeShell.test.ts`. The client checks the answer like
  one from outside, and treats one it cannot read as "no".
- **A message never carries a token, the address of a server or a path on the disk.** What the page knows, every script in it knows.

### Uploads of the page

**WebKit drops the bytes of a `Blob` or `File` from a request to a scheme of an app**, so a form arrives without its file
(`testWebKitDropsTheFileOfAForm`, whose failure would be good news: it says what can go then). Plain bytes arrive
(`testPlainBytesArriveWholeAndLeaveNoFile`). So the page hands the body over in pieces first, and sends the request without one.
`/shell/outbox` is answered by the `Outbox`, which is part of `ShellRouter`:

| Request | Answer |
| --- | --- |
| `POST /shell/outbox` | `{ "id" }` of an empty body |
| `POST /shell/outbox/<id>` with a piece | `{ "size" }` of the whole so far |
| `DELETE /shell/outbox/<id>` | 204, also if there is none |
| `POST /api/v1/documents/upload` with `X-Shell-Body: <id>` and no body | That of the gateway, which gets the collected body |

- **The gateway knows nothing of it**: it sees a normal multipart request (`aFormOfTheClientArrivesWhole`). Nothing about staging belongs
  into `apple/Gateway` or into Python.
- **The page makes the form itself** (`encodeMultipart` in `frontend/src/lib/multipart.ts`), because nothing gives it the bytes of a `FormData`. The
  file is referred to and not read, and only one piece of 4 MiB at a time is in memory. `multipart.test.ts` and
  `aFormOfTheClientArrivesWhole` compare with the same file, `apple/Shell/Tests/Fixtures/client-form.multipart`, so that one side
  cannot change alone.
- **After each piece the page compares the size** with what it has sent, and gives up if it differs: a piece that is lost or there twice would
  break the document, and nobody would notice (`nativeShell.test.ts`). For the same reason the app drops a body to which a piece
  could not be added (`aPieceThatCannotBeReadEndsTheBody`).
- **`X-Shell-Body` is taken for the upload only.** Anywhere else, and with an id that is unknown or used, it is a 422 `invalid_request`, never
  a request that goes on without its body (`noOtherRequestTakesAStagedBody`, `aBodyIsUsedOnce`).
- **The three addresses need `X-Requested-With`**, as the unsafe methods of the gateway do, and for the same reason: a second line
  (`stagingNeedsTheCustomHeader`). While no server is set they answer 401 `not_authenticated`.
- **The limit is the gateway's own, `Gateway.maxBodyBytes`** (413, `whatTheGatewayWouldNotTakeIsNotCollected`). Never write the number down a
  second time.
- **Four bodies at most**, then 429 `rate_limited`. The page sends one file at a time; the other places are for what a reload has left behind. An old
  one never makes room for a new one, since it may be on its way (`thereIsPlaceForAFewOnly`).
- **A body is somebody's document and is deleted** when the gateway has answered, whatever it said (`theFileIsGoneWhateverTheGatewaySays`), ten minutes after
  its last piece (`tenMinutesAfterTheLastPieceItIsGone`), when the page drops it (`aBodyCanBeDropped`), and at sign-out and with another server, where
  `AppModel` empties inbox and outbox together (`everythingCanBeForgotten`; nothing tests the call).
- `testTheUploadDialogAddsADocument` goes the whole way through the real dialog. `aFormOfTheClientBecomesADocument` does all but WebKit on Linux, if
  `FAKE_PAPERLESS_URL` is set.

## The share extension

"Simple Paperless" in the share sheet takes files from other apps and uploads them as whoever is signed in to the app.

- **It only reads the session** (`ReadOnlySessions`). A token that is no longer accepted is for the app to end, which may be running and
  notices by its own next request (`aRevokedTokenLeavesTheSessionToTheApp`). Without a session it says to sign in in the app first
  (`nobodyIsSignedIn`).
- **It uploads through `Gateway.upload(fileAt:named:)`**, which has the checks and the answers of `POST /documents/upload` without a form around the
  file (`aFileWithoutAForm`). Do not build a second way to Paperless-ngx.
- **Each file is copied first**, because that of the other app may be gone a moment later, **and one is sent after the other** (`ShareQueue`): there is
  never more than one copy on the disk (`oneAfterTheOther`).
- **Copy and form are deleted on every path**, also when the share is cancelled (`cancellingWhileAFileIsSent`,
  `cancellingWhileAFileIsFetched`). They are in the `ShareFolder` of this share. The system may end an extension at any time, so a later share clears away
  folders that are older than a day; not younger ones, since two shares can run at once (`whatIsOldIsClearedAway`).
- **The system gives an extension little memory.** Never read a file into `Data`: copy it, and send it from the disk. The one
  exception is a picture that the other app has in memory only, such as a screenshot that was never saved.
- **The activation rule names files and pictures, up to ten of each.** Never `TRUEPREDICATE`: the extension would be offered for texts and links, which
  it cannot send, and Apple's review refuses it.
- `SharedType` chooses among the types in which an app offers one thing, and `SharedName` makes the name, which becomes the title of
  the document (`theTypeThatIsAskedFor`, `theName`).

## Texts

- **Native texts are in String Catalogs, `Localizable.xcstrings`, one for the app and one for the extension**, in English only. Each is
  named in the `Texts.swift` of its program and nowhere else, so that none is forgotten in a translation
  (`everyKeyHasAnEnglishTextAndEveryTextAKey`, `noScreenHasATextOfItsOwn`).
- The reasons for the camera, the local network and the photos are in `Info.plist` and `InfoPlist.xcstrings`, which have to say the same
  (`theInfoPlistSaysTheSameAsItsCatalog`).
- The client inside the app is translated as everywhere, through `frontend/src/i18n/locales/`.

## Building

- **`make apple`** builds the client, writes `Version.xcconfig` and then the Xcode project from `apple/project.yml`. It needs XcodeGen and
  a Mac with Xcode 16 or later. On Linux it does the first two and then stops with an error.
- **The `.xcodeproj` is never committed**, nor edited: the next run overwrites it. Change `project.yml`. A new Swift file needs
  `make apple` again, or Xcode does not know it.
- **The version comes from `VERSION`, and the build number from the number of commits** (`write-version.sh`), because App Store Connect takes each
  build number once. `BUILD_NUMBER` sets another. Never write a version into `project.yml` or an `Info.plist`.
- **The team is in `apple/Local.xcconfig`**, which git ignores (copy `Local.xcconfig.example`). It is somebody's own and not the project's.
- **Without a team** the packages build and all tests run, as in CI. But nothing can be put on a real iPhone, and on a Mac the app
  cannot use the keychain: it shows "Simple Paperless is locked". The commands are in `docs/development/apple-app.md`.
- **The packages build for iOS 17 and macOS 14, with Swift 6.0**: use nothing newer. What Linux has in `FoundationNetworking` needs
  `#if canImport(FoundationNetworking)`.
- An `@unchecked Sendable` needs a comment that says why it is safe: the compiler no longer looks.

## Testing

| Tests | Run on | Against |
| --- | --- | --- |
| `swift test` in `apple/Gateway` | Linux and Mac | The recorded cases, a server inside the tests, and the fake if `FAKE_PAPERLESS_URL` is set |
| `swift test` in `apple/Shell` | Linux and Mac | A stub inside the tests, and for one upload the fake if `FAKE_PAPERLESS_URL` is set |
| `apple/Tests/`, scheme `SimplePaperless` | Mac and iPhone simulator, inside the app | The fake on port 8010 (`make dev-fake`), or at `TEST_RUNNER_FAKE_PAPERLESS_URL` for `xcodebuild` |
| `apple/UITests/`, scheme `SimplePaperlessUITests` | iPhone simulator | The same fake |

- **The job *Apple gateway*** (Linux) runs the two packages, both with the fake; ***Apple app*** (a Mac) runs them once more, then the tests in the app on
  the Mac and in the simulator, the UI test, and a release build for a device.
- **`URLSession` on Linux is another program than Apple's.** It does not hold up a server whose answer is read slowly, and does not keep to the number
  of connections. Those checks in `URLSessionTransportTests` run on Apple's systems only, and so does `theDelegateIsCalled`. A green
  Linux run says little about a change to the transport.
- **In *Apple app*, everything is built first and then tested**, and each test step runs also if one before it failed, so that one
  slow run shows every problem. A new test step gets the same `if`.
- **What was not compiled on a Mac is said to be so in the pull request**, under *Not verified*. On Linux, nothing in `App/`, `Share/`, `Common/`, `Tests/` or
  `UITests/` is compiled; a parser that finds no error proves nothing. The result of *Apple app* is what counts.
- **Wait with `eventually` or `Page.wait`, never for a fixed time**: a runner is slow, and a desk is not.
- One UI test is enough. What can be tested without the screen belongs into a faster test, as in the web client.

## Known limits

- **No single sign-on.** A server that people can only sign in to through an identity provider takes an API token here.
- **A long PDF is loaded whole.** pdf.js asks for parts only at `http` and `https` addresses. The gateway and the scheme handler
  do answer a `Range` (`testThumbnailsAndPartsOfFiles`), but pdf.js does not send one at `app://`.
- **The progress of an upload is not shown.** The page hands the file over to the app in pieces (see "Uploads of the page"), which is quick, and
  the app then sends it to the server without a word about how far it is. So the page shows "Uploading…" without a percentage.
- **An upload is on the disk up to twice for a moment**: as the body that the page has staged, and as the form for Paperless-ngx.
- **The native screens and the share extension are in English only.**
- **`RESCAN_TAG` is empty, and the limits of documents and uploads and the timeout are the defaults**: there is no place to set them. So *Analyse again* is
  not offered.
