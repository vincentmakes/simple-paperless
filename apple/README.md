# The app for iPhone, iPad and Mac

The built web client of this repository in a web view, with a gateway of its own inside. It connects to an existing
Paperless-ngx server directly; no Simple Paperless has to be hosted for it.

| Path | Contents |
| --- | --- |
| `Gateway/` | Swift package: the gateway, a port of `backend/app`. See its [README](Gateway/README.md) |
| `Shell/` | Swift package: what the app needs around the web view and can do without Apple's own libraries |
| `App/` | The app: web view, native screens, scanner, downloads |
| `Share/` | The share extension: sends files of other apps to Paperless-ngx |
| `Common/` | What app and extension are both compiled from |
| `Tests/`, `UITests/` | Tests that run inside the app, and one through its screens |
| `contract/` | The cases by which the two gateways are compared. See its [README](contract/README.md) |
| `scripts/` | Used by the build |
| `project.yml` | The Xcode project, for XcodeGen |
| `Local.xcconfig.example` | To copy to `Local.xcconfig`, with your own signing team |

```bash
make contract                                        # records what the Python gateway answers
for p in Gateway Shell; do (cd apple/$p && swift test); done    # also on Linux, with Swift 6.1
make apple                                           # on a Mac: writes apple/SimplePaperless.xcodeproj
```

All three from the root of the repository.

- How to build and test it on a Mac: [docs/development/apple-app.md](../docs/development/apple-app.md)
- Addresses, messages, settings, what is stored where: [dev/ARCHITECTURE.md](../dev/ARCHITECTURE.md#the-app-for-iphone-ipad-and-mac)
- The rules for changing it, with their reasons: [.claude/rules/apple.md](../.claude/rules/apple.md)
