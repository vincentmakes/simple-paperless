import { screen, waitFor } from "@testing-library/react";
import { useContext, useEffect, useState } from "react";
import { renderRoutes } from "@/test/render";
import DocumentsLayout from "./DocumentsLayout";
import { NextDocumentContext } from "./nextDocumentContext";
import { useDocumentNavigation } from "./useDocumentNavigation";

const mounts = vi.hoisted(() => ({ count: 0 }));
vi.mock("./DocumentsPage", () => ({ default: () => <FakeList /> }));

function FakeList() {
  const { openDocument } = useDocumentNavigation();
  const { provide } = useContext(NextDocumentContext);
  useEffect(() => provide((id) => (id < 43 ? id + 1 : null)), [provide]);
  const [clicks, setClicks] = useState(() => {
    mounts.count += 1;
    return 0;
  });
  return (
    <>
      <button onClick={() => setClicks((n) => n + 1)}>clicks {clicks}</button>
      <button onClick={() => openDocument(41)}>open 41</button>
    </>
  );
}
function FakeDetail() {
  const { openId, openDocument, closeDocument } = useDocumentNavigation();
  const { nextAfter } = useContext(NextDocumentContext);
  return (
    <>
      <p>document {openId}</p>
      <button onClick={() => openDocument(42)}>next</button>
      <button key={openId} onClick={() => openDocument(nextAfter(Number(openId)) ?? 0)}>
        after {openId}
      </button>
      <button onClick={closeDocument}>close</button>
      <input aria-label="title" />
    </>
  );
}

const setup = (route = "/documents?q=bill") => {
  mounts.count = 0;
  return renderRoutes(
    [
      {
        path: "/documents",
        element: <DocumentsLayout />,
        children: [{ path: ":id", element: <FakeDetail /> }],
      },
    ],
    { route },
  );
};
const list = () => screen.getByTestId("document-list");

it("keeps the list mounted, but out of reach, under an open document", async () => {
  const { user, router } = setup();
  expect(document.title).toBe("Documents · Simple Paperless");
  await user.click(screen.getByText("clicks 0"));
  await user.click(screen.getByText("open 41"));
  expect(await screen.findByText("document 41")).toBeInTheDocument();
  expect(router.state.location.search).toBe("?q=bill");
  expect(list()).toHaveAttribute("inert");
  expect(list()).toHaveStyle({ visibility: "hidden" });
  expect(screen.getByTestId("document-overlay")).toHaveFocus();

  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByText("document 41")).not.toBeInTheDocument());
  expect(router.state.location.pathname + router.state.location.search).toBe("/documents?q=bill");
  expect(list()).not.toHaveAttribute("inert");
  expect(screen.getByText("clicks 1")).toBeInTheDocument();
  expect(mounts.count).toBe(1);
  expect(screen.getByText("open 41")).toHaveFocus();
});

it("goes from document to document and back to the list in one step", async () => {
  const { user } = setup();
  await user.click(screen.getByText("open 41"));
  await user.click(await screen.findByText("next"));
  expect(await screen.findByText("document 42")).toBeInTheDocument();
  await user.click(screen.getByText("close"));
  await waitFor(() => expect(screen.queryByText(/^document/)).not.toBeInTheDocument());
});

it("closes to the list when the document was opened by its address", async () => {
  const { user, router } = setup("/documents/41?q=x");
  await user.click(await screen.findByText("close"));
  await waitFor(() => expect(router.state.location.pathname).toBe("/documents"));
  expect(router.state.location.search).toBe("?q=x");
});

it("leaves an Escape typed into a field alone", async () => {
  const { user } = setup("/documents/41");
  await user.type(await screen.findByLabelText("title"), "a{Escape}");
  expect(screen.getByText("document 41")).toBeInTheDocument();
});

it("tells the open document what the list has after it, and keeps the focus in it", async () => {
  const { user } = setup("/documents/41");
  await user.click(await screen.findByText("after 41"));
  expect(await screen.findByText("document 42")).toBeInTheDocument();
  // The button that was pressed is gone with its document.
  expect(screen.getByTestId("document-overlay")).toHaveFocus();
  await user.click(screen.getByText("after 42"));
  await user.click(await screen.findByText("after 43"));
  expect(await screen.findByText("document 0")).toBeInTheDocument();
});
