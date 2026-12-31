"""MkDocs hook: keeps the pages from asking GitHub about the repository.

With a repo_url, the script of Material for MkDocs asks api.github.com for
the stars, forks and latest release, and shows them beside the link to the
repository. The site loads nothing from another host, so this takes away the
attribute by which the script finds the link. The link itself stays.

Named in mkdocs.yml under "hooks:". Does nothing where the attribute is not
found. Standard library only.
"""

import re

COMPONENT = re.compile(r'\sdata-md-component="?source"?(?=[\s>])')


def without_repo_facts(html):
    return COMPONENT.sub('', html)


def on_post_page(output, page, config):
    return without_repo_facts(output)


def on_post_template(output_content, template_name, config):
    # The pages that are not made from a Markdown file (404.html)
    return without_repo_facts(output_content)
