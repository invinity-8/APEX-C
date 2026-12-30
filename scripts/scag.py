import hashlib
import json
import re
import xml.etree.ElementTree as ET
from pathlib import Path
from zipfile import ZipFile

import sys

# Usage: python scripts/scag.py /private/path/to/archive.zip | psql -X -v ON_ERROR_STOP=1
# Do not commit the generated SQL or send it to the browser.
slugs = {
    'archetype-mastermind.xml': 'rogue-mastermind',
    'archetype-swashbuckler.xml': 'rogue-swashbuckler',
    'sorcerer-stormsorcery.xml': 'sorcerer-storm-sorcery',
}
source = 'SCAG'
path = Path(sys.argv[1])

def dump(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":"))

def text_content(node):
    if node is None:
        return ""
    out = []
    block = {"p", "div", "h1", "h2", "h3", "h4", "h5", "li", "tr", "ul", "ol", "table", "br"}
    def visit(e):
        if e.tag in block:
            out.append("\n")
        if e.text:
            out.append(e.text)
        for ch in e:
            visit(ch)
            if ch.tag in ("td", "th"):
                out.append(" | ")
            if ch.tail:
                out.append(ch.tail)
        if e.tag in block:
            out.append("\n")
    visit(node)
    lines = [re.sub(r"[\t\r ]+", " ", s).strip() for s in "".join(out).split("\n")]
    return re.sub(r"\n{3,}", "\n\n", "\n".join(lines)).strip()

def parsed_rule(node):
    return {
        "tag": node.tag,
        "attributes": dict(node.attrib),
        **({"text": node.text.strip()} if node.text and node.text.strip() else {}),
        **({"children": [parsed_rule(c) for c in node]} if len(node) else {}),
    }

files, elements, links = [], [], []
with ZipFile(path) as z:
    seen = set()
    for member in sorted(z.infolist(), key=lambda x:x.filename):
        if not member.filename.lower().endswith(".xml"):
            continue
        slug = slugs.get(Path(member.filename).name)
        if not slug:
            continue
        raw = z.read(member)
        # Decode without removing a possible BOM; preserve the supplied XML text.
        xml = raw.decode("utf-8")
        root = ET.fromstring(raw)
        nodes = root.findall("element")
        files.append({
            "source": source, "archive_name": path.name, "file_path": member.filename,
            "sha256": hashlib.sha256(raw).hexdigest(),
            "element_count": len(nodes), "xml_text": xml,
        })
        for ordinal, e in enumerate(nodes):
            eid = e.attrib["id"]
            if eid in seen:
                raise ValueError(f"duplicate element {source} {eid}")
            seen.add(eid)
            raw_el = ET.tostring(e, encoding="unicode").strip()
            description = text_content(e.find("description"))
            if not description:
                description = text_content(e.find("sheet/description"))
            relationships = [parsed_rule(r) for parent in e.findall("rules") for r in parent]
            rule_ids = []
            for child in e.findall(".//grant"):
                if child.get("id"):
                    rule_ids.append(child.get("id"))
            setters = [parsed_rule(s) for s in e.findall("setters/set")]
            row = {
                "source": source, "element_id": eid, "name": e.attrib["name"],
                "element_type": e.attrib["type"], "declared_source": e.get("source"),
                "file_path": member.filename, "ordinal": ordinal,
                "description_text": description,
                "supports": e.findtext("supports"), "prerequisites": e.findtext("prerequisite"),
                "attributes": dict(e.attrib), "setters": setters,
                "relationships": relationships, "raw_xml": raw_el,
                "sha256": hashlib.sha256(raw_el.encode("utf-8")).hexdigest(),
            }
            if row['element_type'] == 'Archetype':
                links.append(dict(catalogue_relation='dnd_subclass_index', catalogue_category='subclass',
                                  catalogue_slug=slug, source=source, element_id=eid, match_kind='exact'))
                # This export lists Master of Intrigue at 1 but the Rogue path opens at 3.
                # Preserve raw XML. Only normalise the relationship consumed by APEX.
                if slug == 'rogue-mastermind':
                    for r in relationships:
                        if r['attributes'].get('id') == 'ID_WOTC_SCAG_ARCHETYPEFEATURE_MASTER_OF_INTRIGUE':
                            r['attributes']['level'] = '3'
            elements.append(row)

if len(files) != 3 or len(elements) != 19 or len(links) != 3 or {l['catalogue_slug'] for l in links} != set(slugs.values()):
    raise ValueError('Expected the three SCAG paths and their sixteen features')
for e in elements:
    if not e['description_text']:
        raise ValueError(e['element_id'])
    for rel in e['relationships']:
        attrs = rel['attributes']
        if rel['tag'] == 'grant' and attrs.get('type') == 'Archetype Feature' and attrs.get('id') not in seen:
            raise ValueError(attrs['id'])

print('begin;')
for table, rows in [('source_files', files), ('elements', elements), ('reference_links', links)]:
    columns = ','.join(rows[0])
    payload = dump(rows).encode().hex()
    print(f"insert into dnd_owned.{table} ({columns}) select {columns} from jsonb_populate_recordset(null::dnd_owned.{table}, convert_from(decode('{payload}', 'hex'), 'UTF8')::jsonb) on conflict do nothing;")
    if table != 'reference_links':
        key = 'file_path' if table == 'source_files' else 'element_id'
        print(f"do $$ begin if exists (select 1 from jsonb_populate_recordset(null::dnd_owned.{table}, convert_from(decode('{payload}', 'hex'), 'UTF8')::jsonb) x left join dnd_owned.{table} y using(source,{key}) where y.sha256 is distinct from x.sha256) then raise exception 'Source conflict'; end if; end $$;")
print('''do $$ begin
  if (select count(distinct catalogue_slug) from dnd_owned.catalogue_content
      where source='SCAG' and catalogue_relation='dnd_subclass_index' and element_type='Archetype'
      and catalogue_slug in ('rogue-mastermind','rogue-swashbuckler','sorcerer-storm-sorcery')) <> 3
  then raise exception 'SCAG link verification failed'; end if;
end $$;
commit;''')
