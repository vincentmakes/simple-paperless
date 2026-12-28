"""Who is above and below whom among nested tags, and the rules that follow from it.

The rules are those of Paperless-ngx 3.6.3; each function names the place there that it follows.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping

# `Tag.MAX_NESTING_DEPTH`; a tag without a parent is level 1.
MAX_LEVELS = 5


class TagTree:
    """``parents`` maps the id of every tag to that of its parent, or to ``None``."""

    def __init__(self, parents: Mapping[int, int | None]) -> None:
        self._parents = parents

    def above(self, tag: int) -> list[int]:
        """The parent, its parent and so on."""
        chain: list[int] = []
        parent = self._parents.get(tag)
        while parent is not None:
            chain.append(parent)
            parent = self._parents.get(parent)
        return chain

    def below(self, tag: int) -> set[int]:
        return {other for other in self._parents if tag in self.above(other)}

    def with_above(self, tags: Iterable[int]) -> set[int]:
        return {relative for tag in tags for relative in (tag, *self.above(tag))}

    def with_below(self, tags: Iterable[int]) -> set[int]:
        return {relative for tag in tags for relative in (tag, *self.below(tag))}

    def refusal(self, tag: int | None, parent: int | None) -> str | None:
        """Why ``tag`` (``None`` for one that is being created) cannot have this parent.

        `Tag.clean`, which checks in this order.
        """
        if parent is None:
            return None
        if tag == parent:
            return "Cannot set itself as parent."
        line = [parent, *self.above(parent)]
        if tag in line:
            return "Cannot set parent to a descendant."
        level = len(line) + 1
        levels_below = max((self.above(t).index(tag) + 1 for t in self.below(tag)), default=0)
        if level + levels_below > MAX_LEVELS:
            return "Maximum nesting depth exceeded."
        return None

    def replace(self, current: Iterable[int], requested: Iterable[int]) -> set[int]:
        """The tags of a document after all of them were sent anew (`DocumentSerializer.update`).

        A tag that was taken away takes everything below it along, unless a tag that was added in
        the same request needs it.
        """
        current, requested = set(current), set(requested)
        needed = self.with_above(requested - current)
        dropped = self.with_below(current - requested) - needed
        return self.with_above(requested) - dropped

    def modify(self, current: Iterable[int], add: Iterable[int], remove: Iterable[int]) -> set[int]:
        """The tags of a document after a bulk edit (`bulk_edit.modify_tags`): removes first."""
        return (set(current) - self.with_below(remove)) | self.with_above(add)
