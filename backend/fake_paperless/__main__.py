from __future__ import annotations

import argparse

import uvicorn

from fake_paperless.app import create_app


def main() -> None:
    parser = argparse.ArgumentParser(prog="fake_paperless", description="A fake Paperless-ngx.")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8010)
    args = parser.parse_args()
    print("Users: demo/demo, reader/reader (view only), mfa/mfa with the code 123456")
    uvicorn.run(create_app(), host=args.host, port=args.port, log_level="warning")


if __name__ == "__main__":
    main()
