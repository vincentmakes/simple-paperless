"""The demo archive: six years of one household and its freelance business.

Everything derives from one seeded random generator and a fixed "today", so screenshots and
tests always see the same archive.
"""

from __future__ import annotations

import datetime as dt
import random
from dataclasses import dataclass, field, replace

TODAY = dt.date(2026, 12, 15)
FIRST_YEAR = 2021

MONTHS = [
    "January", "February", "March", "April", "May", "June", "July",
    "August", "September", "October", "November", "December",
]  # fmt: skip

TAGS = [
    ("Inbox", "#e3a21a"),
    ("Invoice", "#1f78b4"),
    ("Receipt", "#33a02c"),
    ("Tax 2024", "#b15928"),
    ("Tax 2025", "#e31a1c"),
    ("Insurance", "#6a3d9a"),
    ("Health", "#fb9a99"),
    ("Bank", "#0b7285"),
    ("Contract", "#495057"),
    ("Warranty", "#b2df8a"),
    ("Car", "#ff7f00"),
    ("Home", "#a6cee3"),
    ("Work", "#cab2d6"),
    ("To do", "#ffe066"),
    ("Money", "#2b4c7e"),
    ("Taxes", "#8c510a"),
    ("Utilities", "#5ab4ac"),
    ("Devices", "#c7a76c"),
    ("Statements", "#3a8fa3"),
    ("Cards", "#6bb3c1"),
    ("Household", "#8c62b8"),
    ("Motor", "#aa8bcb"),
    ("Deductions", "#ee5a5f"),
    ("Prepayments", "#f28b82"),
    ("Power", "#80cbb4"),
    ("Water", "#3fa7c4"),
    ("Internet", "#3f8f87"),
    ("Kitchen", "#dbbd86"),
    ("Laundry", "#a5854c"),
    ("Clients", "#a882bd"),
    ("Brightside Studio", "#b5478f"),
    ("Website relaunch", "#d784bb"),
    ("Orchard & Finch", "#7b5ea7"),
    ("Meridian Publishing", "#8f77c9"),
    ("Service", "#f59a45"),
    ("Parking", "#c4650f"),
]
# Four branches. "Money" and "Work" have four levels, one less than Paperless-ngx allows, so that
# there is room to try nesting by hand. "Money" has no documents of its own, the others do.
TAG_PARENTS = {
    "Bank": "Money",
    "Taxes": "Money",
    "Tax 2024": "Taxes",
    "Tax 2025": "Taxes",
    "Utilities": "Home",
    "Devices": "Home",
    "Insurance": "Money",
    "Statements": "Bank",
    "Cards": "Bank",
    "Household": "Insurance",
    "Motor": "Insurance",
    "Deductions": "Tax 2025",
    "Prepayments": "Tax 2025",
    "Power": "Utilities",
    "Water": "Utilities",
    "Internet": "Utilities",
    "Kitchen": "Devices",
    "Laundry": "Devices",
    "Clients": "Work",
    "Brightside Studio": "Clients",
    "Orchard & Finch": "Clients",
    "Meridian Publishing": "Clients",
    "Website relaunch": "Brightside Studio",
    "Service": "Car",
    "Parking": "Car",
}
CORRESPONDENTS = [
    "City Power", "Aqua Water Works", "Northwind Telecom", "Fibernet", "Harbour Bank",
    "Evergreen Insurance", "Medica Health Insurance", "Dr. Lindqvist Dental Practice",
    "Tax Office", "Brightside Studio", "Orchard & Finch", "Meridian Publishing", "Cloudhost",
    "Riverside Garage", "Linden Property Management", "Volt & Wire Electronics",
    "Nordhaus Furniture", "City Council",
]  # fmt: skip
DOCUMENT_TYPES = [
    "Invoice", "Receipt", "Statement", "Contract", "Policy",
    "Letter", "Certificate", "Manual", "Tax form",
]  # fmt: skip
# The names form folders when they are split at "/", up to four levels. Several are a folder and a
# storage path at once, such as "Home" and "Finance/Taxes/2025".
STORAGE_PATHS = [
    ("Finance/Bank", "finance/bank/{{ created_year }}/{{ title }}"),
    ("Finance/Taxes", "finance/taxes/{{ created_year }}/{{ title }}"),
    ("Finance/Insurance", "finance/insurance/{{ correspondent }}/{{ created_year }}/{{ title }}"),
    ("Home/Utilities", "home/utilities/{{ correspondent }}/{{ created }} {{ title }}"),
    ("Home/Contracts", "home/contracts/{{ correspondent }}/{{ title }}"),
    ("Home", "home/{{ document_type }}/{{ created }} {{ title }}"),
    ("Car", "car/{{ created_year }}/{{ title }}"),
    ("Health", "health/{{ created_year }}/{{ correspondent }}/{{ title }}"),
    ("Work/Invoices", "work/invoices/{{ created_year }}/{{ title }}"),
    ("Work/Travel/Receipts", "work/travel/receipts/{{ created }} {{ title }}"),
    ("Finance/Bank/Cards", "finance/bank/cards/{{ created_year }}/{{ title }}"),
    ("Finance/Taxes/2024", "finance/taxes/2024/{{ document_type }}/{{ title }}"),
    ("Finance/Taxes/2025", "finance/taxes/2025/{{ document_type }}/{{ title }}"),
    ("Finance/Taxes/2025/Receipts", "finance/taxes/2025/receipts/{{ created }} {{ title }}"),
    ("Home/Utilities/Power", "home/utilities/power/{{ created }} {{ title }}"),
    ("Home/Utilities/Water", "home/utilities/water/{{ created }} {{ title }}"),
    ("Home/Devices", "home/devices/{{ title }}/{{ created }} {{ document_type }}"),
    ("Home/Devices/Manuals", "home/devices/manuals/{{ title }}"),
    ("Work/Clients/Brightside Studio", "work/clients/brightside/{{ created }} {{ title }}"),
    (
        "Work/Clients/Brightside Studio/Invoices",
        "work/clients/brightside/invoices/{{ created_year }}/{{ title }}",
    ),
    (
        "Work/Clients/Orchard & Finch/Invoices",
        "work/clients/orchard-finch/invoices/{{ created_year }}/{{ title }}",
    ),
    (
        "Work/Clients/Meridian Publishing/Invoices",
        "work/clients/meridian/invoices/{{ created_year }}/{{ title }}",
    ),
    ("Car/Service", "car/service/{{ created_year }}/{{ title }}"),
    ("Car/Parking", "car/parking/{{ created }} {{ title }}"),
]
# Belongs to `demo` alone. The documents in it do not, so `reader` sees documents that carry the
# id of a storage path missing from their list, as happens on a real server.
PRIVATE_STORAGE_PATHS = frozenset({"Health"})


@dataclass
class Document:
    id: int
    title: str
    created: dt.date
    added: dt.datetime
    modified: dt.datetime
    correspondent: int | None = None
    document_type: int | None = None
    storage_path: int | None = None
    tags: list[int] = field(default_factory=list)
    content: str = ""
    original_file_name: str = ""
    mime_type: str = "application/pdf"
    # An archived PDF next to an original that is none, as text recognition makes from a scan.
    archived_scan: bool = False
    page_count: int | None = 1
    archive_serial_number: int | None = None
    owner: int | None = 1
    notes: list[dict] = field(default_factory=list)
    # The bytes of a real upload; seeded documents are drawn on demand instead.
    upload: bytes | None = None
    # How far the pages of a PDF have been turned since, clockwise.
    turned: int = 0
    # `False`: only the owner may change it. The others see it all the same.
    shared: bool = True


@dataclass
class SavedView:
    """A view belongs to one user, may be shared read-only, and is everybody's without an owner."""

    id: int
    name: str
    # (rule type, value), as the real server stores them.
    rules: list[tuple[int, str | None]]
    sort_field: str | None = "created"
    sort_reverse: bool = True
    show_on_dashboard: bool = False
    show_in_sidebar: bool = False
    owner: int | None = 1
    viewers: frozenset[int] = frozenset()


@dataclass(frozen=True)
class _Draft:
    created: dt.date
    title: str
    correspondent: str | None = None
    type: str | None = None
    tags: tuple[str, ...] = ()
    pages: int = 1
    image: bool = False


def _recurring() -> list[_Draft]:
    drafts: list[_Draft] = []

    def add(year: int, month: int, day: int, title: str, *args, **kwargs) -> None:
        created = dt.date(year, month, day)
        if created <= TODAY:
            drafts.append(_Draft(created, title, *args, **kwargs))

    for year in range(FIRST_YEAR, TODAY.year + 1):
        for quarter in range(1, 5):
            last = quarter * 3
            add(
                year,
                last,
                4,
                f"Electricity bill Q{quarter} {year}",
                "City Power",
                "Invoice",
                ("Invoice", "Home"),
                2,
            )
            add(
                year,
                last,
                11,
                f"Internet bill Q{quarter} {year}",
                "Fibernet",
                "Invoice",
                ("Invoice", "Home", "Work"),
            )
            if year >= 2023:
                add(
                    year,
                    last,
                    10,
                    f"Advance tax payment Q{quarter} {year}",
                    "Tax Office",
                    "Letter",
                    ("Work",),
                )
            if year >= 2023:
                add(
                    year,
                    last,
                    8,
                    f"Credit card statement Q{quarter} {year}",
                    "Harbour Bank",
                    "Statement",
                    ("Cards",),
                    3,
                )
        for half, month in ((1, 6), (2, 12)):
            add(
                year,
                month,
                9,
                f"Water statement {year}/{half}",
                "Aqua Water Works",
                "Statement",
                ("Home",),
                2,
            )
            add(
                year,
                month - 3,
                21,
                f"Reimbursement of expenses {MONTHS[month - 4]} {year}",
                "Medica Health Insurance",
                "Statement",
                ("Health", "Insurance"),
            )
        for month in range(2, 13, 2):
            add(
                year,
                month,
                1,
                f"Account statement {MONTHS[month - 1]} {year}",
                "Harbour Bank",
                "Statement",
                ("Bank",),
                4,
            )
        if year >= 2024:
            for month in range(1, 13):
                add(
                    year,
                    month,
                    16,
                    f"Mobile phone invoice {MONTHS[month - 1]} {year}",
                    "Northwind Telecom",
                    "Invoice",
                    ("Invoice",),
                    2,
                )
        if year >= 2022:
            add(
                year,
                1,
                8,
                f"Electricity meter reading {year}",
                "City Power",
                "Letter",
                ("Home",),
            )
        if year >= 2023:
            add(year, 4, 28, f"Road tax notice {year}", "City Council", "Letter", ("Car",))
        add(
            year,
            1,
            5,
            f"Home contents insurance policy {year}",
            "Evergreen Insurance",
            "Policy",
            ("Insurance", "Home"),
            6,
        )
        add(
            year,
            1,
            12,
            f"Car insurance renewal {year}",
            "Evergreen Insurance",
            "Policy",
            ("Insurance", "Car"),
            4,
        )
        add(
            year,
            1,
            20,
            f"Health insurance premium {year}",
            "Medica Health Insurance",
            "Letter",
            ("Insurance", "Health"),
            2,
        )
        add(
            year,
            2,
            18,
            f"Annual hosting invoice {year}",
            "Cloudhost",
            "Invoice",
            ("Invoice", "Work"),
        )
        add(
            year,
            3,
            14,
            f"Car service and oil change {year}",
            "Riverside Garage",
            "Invoice",
            ("Invoice", "Car"),
            2,
        )
        add(year, 5, 23, f"Income tax assessment {year - 1}", "Tax Office", "Tax form", (), 8)
        add(
            year,
            6,
            27,
            f"Service charge statement {year - 1}",
            "Linden Property Management",
            "Statement",
            ("Home",),
            5,
        )
        add(
            year,
            9,
            17,
            f"Dental check-up {year}",
            "Dr. Lindqvist Dental Practice",
            "Invoice",
            ("Health", "Invoice"),
        )
        add(
            year,
            10,
            29,
            f"Winter tyre change {year}",
            "Riverside Garage",
            "Receipt",
            ("Receipt", "Car"),
        )
        add(
            year,
            11,
            3,
            f"Resident parking permit {year + 1}",
            "City Council",
            "Certificate",
            ("Car",),
        )
    return drafts


_CLIENTS = ("Brightside Studio", "Orchard & Finch", "Meridian Publishing")


def _freelance(rng: random.Random) -> list[_Draft]:
    """Invoices written to clients, numbered per year."""
    subjects = ("Website relaunch", "Brochure design", "Icon set", "Book cover", "Workshop",
                "Annual report layout", "Newsletter templates", "Trade fair stand")  # fmt: skip
    drafts = []
    for year in range(FIRST_YEAR + 1, TODAY.year + 1):
        days = sorted(rng.sample(range(5, 340), 11))
        for number, day in enumerate(days, start=1):
            title = f"Invoice {year}-{number:03d} {rng.choice(subjects)}"
            created = dt.date(year, 1, 1) + dt.timedelta(days=day)
            drafts.append(_Draft(created, title, rng.choice(_CLIENTS), "Invoice",
                                 ("Work", "Invoice"), rng.choice((1, 1, 2))))  # fmt: skip
    return drafts


def _one_offs() -> list[_Draft]:
    d = dt.date
    electronics, furniture = "Volt & Wire Electronics", "Nordhaus Furniture"
    landlord, council = "Linden Property Management", "City Council"
    brightside, garage = "Brightside Studio", "Riverside Garage"
    warranty = ("Receipt", "Warranty", "Home")
    return [
        _Draft(d(2021, 2, 26), "Rental contract Linden Street 14", landlord, "Contract",
               ("Contract", "Home"), 14),
        _Draft(d(2021, 3, 1), "Handover protocol Linden Street 14", landlord, "Certificate",
               ("Home",), 5),
        _Draft(d(2021, 3, 3), "Certificate of residence registration", council, "Certificate"),
        _Draft(d(2021, 3, 19), "Dishwasher", electronics, "Receipt", warranty),
        _Draft(d(2021, 3, 19), "Dishwasher operating manual", electronics, "Manual",
               ("Home",), 36),
        _Draft(d(2021, 4, 8), "Oak dining table", furniture, "Receipt", warranty),
        _Draft(d(2021, 7, 30), "Business registration", council, "Certificate", ("Work",), 2),
        _Draft(d(2021, 8, 12), "Business account agreement", "Harbour Bank", "Contract",
               ("Bank", "Contract", "Work"), 11),
        _Draft(d(2021, 11, 26), "Espresso machine", electronics, "Receipt", warranty),
        _Draft(d(2022, 1, 14), "Framework agreement Brightside Studio", "Brightside Studio",
               "Contract", ("Contract", "Work"), 7),
        _Draft(d(2022, 5, 6), "Sofa delivery note", furniture, "Letter", ("Home",)),
        _Draft(d(2022, 5, 6), "Sofa", furniture, "Receipt", warranty),
        _Draft(d(2022, 9, 2), "27 inch monitor", electronics, "Receipt",
               ("Receipt", "Warranty", "Work")),
        _Draft(d(2023, 2, 9), "Mobile phone contract", "Northwind Telecom", "Contract",
               ("Contract",), 9),
        _Draft(d(2023, 4, 21), "Used car purchase agreement", "Riverside Garage", "Contract",
               ("Contract", "Car", "Warranty"), 3),
        _Draft(d(2023, 4, 25), "Vehicle registration", council, "Certificate", ("Car",), 2),
        _Draft(d(2023, 6, 15), "Eye test and glasses prescription", None, "Certificate",
               ("Health",)),
        _Draft(d(2023, 10, 5), "Rent adjustment notice", landlord, "Letter", ("Home",), 2),
        _Draft(d(2023, 12, 11), "Washing machine", electronics, "Receipt", warranty),
        _Draft(d(2023, 12, 11), "Washing machine operating manual", electronics, "Manual",
               ("Home",), 48),
        _Draft(d(2024, 3, 22), "Publishing agreement Meridian", "Meridian Publishing",
               "Contract", ("Contract", "Work", "Tax 2024"), 12),
        _Draft(d(2024, 5, 17), "Office chair", furniture, "Receipt",
               ("Receipt", "Work", "Warranty", "Tax 2024")),
        _Draft(d(2024, 7, 1), "Vaccination record", None, "Certificate", ("Health",), 2),
        _Draft(d(2024, 8, 19), "Accident report rear bumper", "Evergreen Insurance", "Letter",
               ("Car", "Insurance"), 3),
        _Draft(d(2024, 9, 4), "Bumper repair estimate", "Riverside Garage", "Letter", ("Car",)),
        _Draft(d(2025, 1, 30), "Laptop", electronics, "Receipt",
               ("Receipt", "Warranty", "Work", "Tax 2025")),
        _Draft(d(2025, 2, 13), "Root canal treatment plan", "Dr. Lindqvist Dental Practice",
               "Letter", ("Health",), 2),
        _Draft(d(2025, 6, 11), "Donation receipt city library", None, "Certificate",
               ("Tax 2025",)),
        _Draft(d(2025, 11, 20), "Bookshelf", furniture, "Receipt", warranty),
        _Draft(d(2026, 4, 17), "Standing desk", furniture, "Receipt",
               ("Receipt", "Warranty", "Work")),
        _Draft(d(2026, 8, 6), "Internet contract extension", "Fibernet", "Contract",
               ("Contract", "Home"), 6),
        _Draft(d(2026, 10, 14), "Boiler maintenance appointment", landlord, "Letter",
               ("Home", "To do")),
        _Draft(d(2026, 11, 25), "Request for missing tax documents", "Tax Office", "Letter",
               ("To do", "Tax 2025")),
        # Devices, with their manuals and repairs.
        _Draft(d(2021, 11, 26), "Espresso machine operating manual", electronics, "Manual",
               ("Home",), 24),
        _Draft(d(2022, 8, 18), "Vacuum cleaner", electronics, "Receipt", warranty),
        _Draft(d(2022, 8, 18), "Vacuum cleaner operating manual", electronics, "Manual",
               ("Home",), 20),
        _Draft(d(2024, 7, 9), "Refrigerator", electronics, "Receipt", warranty),
        _Draft(d(2024, 7, 9), "Refrigerator operating manual", electronics, "Manual",
               ("Home",), 32),
        _Draft(d(2024, 10, 22), "Dishwasher pump repair", electronics, "Invoice",
               ("Invoice", "Home")),
        _Draft(d(2025, 3, 6), "Tumble dryer", electronics, "Receipt", warranty),
        _Draft(d(2025, 3, 6), "Tumble dryer operating manual", electronics, "Manual",
               ("Home",), 28),
        _Draft(d(2026, 7, 15), "Washing machine door seal repair", electronics, "Invoice",
               ("Invoice", "Home")),
        # The relaunch of a client's website.
        _Draft(d(2024, 1, 11), "Relaunch briefing", brightside, "Letter", ("Work",), 4),
        _Draft(d(2024, 1, 25), "Relaunch quote", brightside, "Letter", ("Work",), 2),
        _Draft(d(2024, 2, 29), "Relaunch site map", brightside, None, ("Work",), 3),
        _Draft(d(2024, 4, 5), "Relaunch meeting notes design review", brightside, None,
               ("Work",), 2),
        _Draft(d(2024, 6, 14), "Relaunch meeting notes user test", brightside, None,
               ("Work",), 2),
        _Draft(d(2024, 9, 27), "Relaunch acceptance protocol", brightside, "Certificate",
               ("Work",), 3),
        _Draft(d(2025, 10, 8), "Maintenance agreement Brightside Studio", brightside, "Contract",
               ("Contract", "Work"), 5),
        _Draft(d(2026, 9, 23), "Brand guide", brightside, "Manual", ("Work",), 18),
        # What the garage did besides the yearly service, and an insurance claim.
        _Draft(d(2023, 5, 30), "Vehicle inspection report 2023", garage, "Certificate", ("Car",)),
        _Draft(d(2024, 9, 18), "Bumper repair", garage, "Invoice", ("Invoice", "Car"), 2),
        _Draft(d(2024, 10, 2), "Claim settlement rear bumper", "Evergreen Insurance", "Letter",
               ("Car", "Insurance")),
        _Draft(d(2025, 5, 28), "Vehicle inspection report 2025", garage, "Certificate", ("Car",)),
        _Draft(d(2025, 8, 21), "Brake pads and discs", garage, "Invoice", ("Invoice", "Car"), 2),
        _Draft(d(2023, 3, 16), "Water damage report kitchen", "Evergreen Insurance", "Letter",
               ("Home", "Insurance"), 3),
        _Draft(d(2023, 4, 12), "Claim settlement water damage", "Evergreen Insurance", "Letter",
               ("Home", "Insurance")),
        # Receipts for the tax return of 2025.
        _Draft(d(2025, 2, 6), "Desk lamp", furniture, "Receipt", ("Receipt", "Work")),
        _Draft(d(2025, 3, 27), "Train ticket design conference", None, "Receipt",
               ("Receipt", "Work")),
        _Draft(d(2025, 3, 28), "Hotel design conference", None, "Receipt", ("Receipt", "Work")),
        _Draft(d(2025, 5, 13), "Font licence", None, "Receipt", ("Receipt", "Work")),
        _Draft(d(2025, 7, 2), "Printer paper and toner", electronics, "Receipt",
               ("Receipt", "Work")),
        _Draft(d(2025, 9, 25), "Train ticket client workshop", None, "Receipt",
               ("Receipt", "Work")),
        _Draft(d(2025, 11, 6), "External hard drive", electronics, "Receipt",
               ("Receipt", "Warranty", "Work")),
        # Photos taken with a phone.
        _Draft(d(2022, 11, 13), "Grandma's apple cake recipe", image=True),
        _Draft(d(2023, 8, 27), "Parking receipt harbour", None, "Receipt", ("Receipt", "Car"),
               image=True),
        _Draft(d(2024, 2, 8), "Whiteboard relaunch workshop", "Brightside Studio", None,
               ("Work",), image=True),
        _Draft(d(2025, 9, 9), "Hardware store receipt", None, "Receipt", ("Receipt", "Home"),
               image=True),
        _Draft(d(2026, 12, 6), "Restaurant receipt client dinner", None, "Receipt",
               ("Receipt", "Work"), image=True),
        # Scans nobody has filed yet.
        _Draft(d(2022, 3, 28), "Scan 2022-03-28 18.04"),
        _Draft(d(2023, 1, 16), "Scan 2023-01-16 09.31", pages=3),
        _Draft(d(2024, 6, 3), "Scan 2024-06-03 20.12"),
        _Draft(d(2025, 4, 24), "Scan 2025-04-24 07.55", pages=2),
        _Draft(d(2026, 9, 1), "Scan 2026-09-01 12.40"),
        _Draft(d(2026, 12, 12), "Scan 2026-12-12 17.26", pages=2),
        _Draft(d(2026, 12, 14), "Letter from the housing association", None, "Letter"),
    ]  # fmt: skip


# Their invoices are costs of the business; the others with "Work" were written to clients.
_EXPENSES = ("Cloudhost", "Fibernet")
_TAG_BY_TITLE = (
    ("Account statement", "Statements"),
    ("Home contents insurance", "Household"),
    ("Water damage", "Household"),
    ("Claim settlement water damage", "Household"),
    ("Car insurance", "Motor"),
    ("Accident report", "Motor"),
    ("Claim settlement rear bumper", "Motor"),
    ("Electricity ", "Power"),
    ("Water statement", "Water"),
    ("Internet ", "Internet"),
    ("Dishwasher", "Kitchen"),
    ("Espresso machine", "Kitchen"),
    ("Refrigerator", "Kitchen"),
    ("Washing machine", "Laundry"),
    ("Tumble dryer", "Laundry"),
    ("Vacuum cleaner", "Devices"),
    ("Car service", "Service"),
    ("Winter tyre change", "Service"),
    ("Bumper repair", "Service"),
    ("Vehicle inspection", "Service"),
    ("Brake pads", "Service"),
    ("Resident parking permit", "Parking"),
    ("Parking receipt", "Parking"),
)


def _with_situational_tags(draft: _Draft) -> _Draft:
    """Tax tags on what a freelancer files with the return, the deeper tags of each branch, and
    the inbox on the newest."""
    tags = list(draft.tags)
    for year in (2024, 2025):
        deductible = "Work" in tags and draft.type in ("Invoice", "Receipt")
        if deductible and draft.created.year == year and f"Tax {year}" not in tags:
            tags.append(f"Tax {year}")
        if draft.title == f"Income tax assessment {year}":
            tags.append(f"Tax {year}")
        if draft.title.startswith("Advance tax payment") and draft.created.year == year:
            tags.append(f"Tax {year}")
    if "Tax 2025" in tags:
        if draft.title.startswith("Advance tax payment"):
            tags.append("Prepayments")
        elif draft.type in ("Receipt", "Certificate") or draft.correspondent in _EXPENSES:
            tags.append("Deductions")
    tags += [tag for start, tag in _TAG_BY_TITLE if draft.title.startswith(start)]
    if draft.correspondent in _CLIENTS:
        relaunch = draft.correspondent == "Brightside Studio" and "relaunch" in draft.title.lower()
        tags.append("Website relaunch" if relaunch else draft.correspondent)
    if draft.created > TODAY - dt.timedelta(days=14):
        tags.insert(0, "Inbox")
    return replace(draft, tags=_with_parent_tags(tags))


def _with_parent_tags(tags: list[str]) -> tuple[str, ...]:
    """As on the real server, a document with a tag has all the tags above it."""
    complete = list(tags)
    for name in complete:  # grows while it is walked, so parents of parents get their turn
        parent = TAG_PARENTS.get(name)
        if parent and parent not in complete:
            complete.append(parent)
    return tuple(complete)


_BY_CORRESPONDENT = {
    "Harbour Bank": "Finance/Bank",
    "Tax Office": "Finance/Taxes",
    "Evergreen Insurance": "Finance/Insurance",
    "Medica Health Insurance": "Health",
    "Dr. Lindqvist Dental Practice": "Health",
    "City Power": "Home/Utilities/Power",
    "Aqua Water Works": "Home/Utilities/Water",
    "Fibernet": "Home/Utilities",
    "Linden Property Management": "Home",
    "Nordhaus Furniture": "Home",
    "Volt & Wire Electronics": "Home",
    "Riverside Garage": "Car/Service",
    "Cloudhost": "Work/Invoices",
}
_BY_TITLE = {
    "Rental contract Linden Street 14": "Home/Contracts",
    "Internet contract extension": "Home/Contracts",
    "Mobile phone contract": "Home/Contracts",
    "Used car purchase agreement": "Car",
    "Vehicle registration": "Car",
    "Whiteboard relaunch workshop": "Work/Clients/Brightside Studio",
    "Maintenance agreement Brightside Studio": "Work/Clients/Brightside Studio",
    "Brand guide": "Work/Clients/Brightside Studio",
    "Eye test and glasses prescription": "Health",
    "Vaccination record": "Health",
    "Hardware store receipt": "Home",
    "Parking receipt harbour": "Work/Travel/Receipts",
    "Restaurant receipt client dinner": "Work/Travel/Receipts",
}


def _storage_path(draft: _Draft) -> str | None:
    """Where the document is filed. Mobile phone invoices and loose scans never were."""
    title = draft.title
    if name := _BY_TITLE.get(title):
        return name
    if title.startswith("Resident parking permit"):
        return "Car/Parking"
    if title.startswith("Road tax notice"):
        return "Car"
    if title.startswith("Credit card statement"):
        return "Finance/Bank/Cards"
    if "Deductions" in draft.tags and draft.type != "Invoice":
        return "Finance/Taxes/2025/Receipts"
    if draft.correspondent == "Tax Office":
        for year in (2024, 2025):
            if f"Tax {year}" in draft.tags and "Request" not in title:
                return f"Finance/Taxes/{year}"
    if title.startswith("Relaunch "):
        return "Work/Clients/Brightside Studio"
    if draft.type == "Invoice" and title.startswith("Invoice "):
        # Each client has had a folder since 2024.
        if draft.created.year < 2024:
            return "Work/Invoices"
        return f"Work/Clients/{draft.correspondent}/Invoices"
    if title.endswith("operating manual"):
        return "Home/Devices/Manuals"
    if "Devices" in draft.tags:
        return "Home/Devices"
    return _BY_CORRESPONDENT.get(draft.correspondent or "")


# The other photos have no archived version, as when text recognition is off.
_ARCHIVED_PHOTOS = frozenset({"Hardware store receipt", "Restaurant receipt client dinner"})

_PHOTO_TEXT = {
    "Grandma's apple cake recipe": (
        "1 kg apples\n200 g butter\n180 g sugar\n4 eggs\n300 g flour\n"
        "1 teaspoon cinnamon\n\nBake for 50 minutes at 180 degrees."
    ),
    "Whiteboard relaunch workshop": (
        "Goals\n- fewer pages\n- faster search\n\nNext steps\n- site map until Friday\n"
        "- first draft in two weeks"
    ),
}


def _content(draft: _Draft, rng: random.Random) -> str:
    """Plausible recognised text of the first page."""
    if draft.title in _PHOTO_TEXT:
        return f"{draft.title}\n\n{_PHOTO_TEXT[draft.title]}"
    reference = f"{rng.randint(1000, 9999)}-{rng.randint(100000, 999999)}"
    lines = [
        draft.correspondent or "",
        draft.title,
        f"Date: {draft.created:%d %B %Y}",
        f"Reference: {reference}",
        "",
    ]
    if draft.type in ("Invoice", "Receipt"):
        net = 0.0
        for item in rng.sample(
            ["Base fee", "Consumption", "Material", "Labour", "Delivery", "Service", "Licence"], 3
        ):
            amount = round(rng.uniform(8, 240), 2)
            net += amount
            lines.append(f"{item}: EUR {amount:.2f}")
        lines += [
            f"VAT 19 %: EUR {net * 0.19:.2f}",
            f"Total amount: EUR {net * 1.19:.2f}",
            "",
            "Please transfer the amount within 14 days, quoting the reference.",
        ]
    elif draft.type == "Statement":
        opening = rng.uniform(300, 4000)
        lines += [
            f"Opening balance: EUR {opening:.2f}",
            f"Closing balance: EUR {opening + rng.uniform(-250, 900):.2f}",
            "",
            "Please check this statement and report differences within six weeks.",
        ]
    elif draft.type in ("Contract", "Policy"):
        lines += [
            "Section 1: Subject of the agreement",
            "Section 2: Term and notice period (three months to the end of a year)",
            "Section 3: Payment",
            "Section 4: Liability",
            "Signed by both parties.",
        ]
    else:
        lines += [
            "Dear Dana Winter,",
            "please find the details of the above matter on the following lines.",
            "If you have any questions, call us on weekdays between 9 am and 5 pm.",
            "Kind regards",
        ]
    return "\n".join(lines).strip()


def _file_name(draft: _Draft, number: int) -> str:
    if draft.image:
        return f"IMG_{number:04d}.jpg"
    if draft.title.startswith("Scan "):
        return f"{draft.title.replace(' ', '_')}.pdf"
    slug = "".join(char if char.isalnum() else "_" for char in draft.title.lower())
    return f"{slug}.pdf" if number % 3 else f"scan_{number:04d}.pdf"


def seed_documents() -> list[Document]:
    rng = random.Random(20261215)
    drafts = _recurring() + _freelance(rng) + _one_offs()
    drafts.sort(key=lambda draft: (draft.created, draft.title))

    tag_ids = {name: number for number, (name, _) in enumerate(TAGS, start=1)}
    correspondent_ids = {name: number for number, name in enumerate(CORRESPONDENTS, start=1)}
    type_ids = {name: number for number, name in enumerate(DOCUMENT_TYPES, start=1)}
    path_ids = {name: number for number, (name, _) in enumerate(STORAGE_PATHS, start=1)}

    end_of_today = dt.datetime.combine(TODAY, dt.time(21, 59, 59), dt.UTC)
    documents = []
    serial_number = 0
    for number, draft in enumerate(map(_with_situational_tags, drafts), start=1):
        added_day = min(draft.created + dt.timedelta(days=rng.randint(0, 9)), TODAY)
        added = dt.datetime.combine(
            added_day, dt.time(rng.randint(7, 21), rng.randint(0, 59), rng.randint(0, 59)), dt.UTC
        )
        # Paper originals worth keeping carry an archive serial number.
        if draft.type in ("Contract", "Certificate"):
            serial_number += 1
        documents.append(
            Document(
                id=number,
                title=draft.title,
                created=draft.created,
                added=added,
                modified=min(added + dt.timedelta(seconds=rng.randint(20, 90_000)), end_of_today),
                correspondent=correspondent_ids.get(draft.correspondent or ""),
                document_type=type_ids.get(draft.type or ""),
                storage_path=path_ids.get(_storage_path(draft) or ""),
                tags=sorted(tag_ids[name] for name in draft.tags),
                content=_content(draft, rng),
                original_file_name=_file_name(draft, number),
                mime_type="image/jpeg" if draft.image else "application/pdf",
                archived_scan=draft.title in _ARCHIVED_PHOTOS,
                page_count=None if draft.image else draft.pages,
                archive_serial_number=serial_number
                if draft.type in ("Contract", "Certificate")
                else None,
            )
        )
    _add_notes(documents)
    return documents


def _add_notes(documents: list[Document]) -> None:
    user = {"id": 1, "username": "demo", "first_name": "Dana", "last_name": "Winter"}
    notes = {
        "Rent adjustment notice": "Checked against the rent index: the increase is within limits.",
        "Request for missing tax documents": "Send the donation receipt and the laptop invoice.",
        "Accident report rear bumper": "Claim closed, the insurance paid in full.",
    }
    for number, document in enumerate(
        (document for document in documents if document.title in notes), start=1
    ):
        document.notes.append(
            {
                "id": number,
                "note": notes[document.title],
                "created": (document.added + dt.timedelta(days=1)).isoformat(),
                "user": user,
            }
        )


def seed_saved_views() -> list[SavedView]:
    """The views of `demo`, one of them shared with `reader`."""

    def number(names: list[str], name: str) -> str:
        return str(names.index(name) + 1)

    tags = [name for name, _ in TAGS]
    paths = [name for name, _ in STORAGE_PATHS]
    return [
        SavedView(1, "Inbox", [(22, number(tags, "Inbox"))], sort_field="added"),
        SavedView(
            2,
            "Invoices this year",
            [(28, number(DOCUMENT_TYPES, "Invoice")), (44, f"{TODAY.year}-01-01")],
        ),
        SavedView(
            3,
            "Finance",
            [(30, number(paths, name)) for name in paths if name.startswith("Finance/")],
            viewers=frozenset({2}),
        ),
        SavedView(
            4,
            "Bank statements, oldest first",
            [
                (26, number(CORRESPONDENTS, "Harbour Bank")),
                (28, number(DOCUMENT_TYPES, "Statement")),
            ],
            sort_reverse=False,
        ),
        # Made in the official interface: this app has the tag, but no filter for custom fields.
        SavedView(
            5,
            "Contracts with a notice period (made in Paperless-ngx)",
            [(6, number(tags, "Contract")), (42, '["Notice period", "exists", true]')],
            show_in_sidebar=True,
        ),
    ]
