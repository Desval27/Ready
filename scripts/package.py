#!/usr/bin/env python3
"""Build a local, dependency-free VSIX. No Marketplace upload or network access."""
import json
from pathlib import Path
import zipfile
from xml.sax.saxutils import escape

ROOT = Path(__file__).resolve().parent.parent
manifest = json.loads((ROOT / 'package.json').read_text())
version = manifest['version']
destination = ROOT / f"{manifest['name']}-{version}.vsix"
xml = f'''<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011">
 <Metadata>
  <Identity Language="en-US" Id="{manifest['name']}" Version="{version}" Publisher="{manifest['publisher']}"/>
  <DisplayName>{escape(manifest['displayName'])}</DisplayName>
  <Description xml:space="preserve">{escape(manifest['description'])}</Description>
  <Icon>extension/{escape(manifest['icon'])}</Icon>
  <License>extension/LICENSE</License>
  <Tags>commodore,c64,basic,vice</Tags><Categories>Programming Languages,Other</Categories>
  <Properties>
   <Property Id="Microsoft.VisualStudio.Code.Engine" Value="{manifest['engines']['vscode']}"/>
   <Property Id="Microsoft.VisualStudio.Code.ExtensionKind" Value="workspace"/>
   <Property Id="Microsoft.VisualStudio.Code.ExecutesCode" Value="true"/>
  </Properties>
 </Metadata>
 <Installation><InstallationTarget Id="Microsoft.VisualStudio.Code"/></Installation>
 <Dependencies/>
 <Assets>
  <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true"/>
  <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true"/>
  <Asset Type="Microsoft.VisualStudio.Services.Icons.Default" Path="extension/{escape(manifest['icon'])}" Addressable="true"/>
  <Asset Type="Microsoft.VisualStudio.Services.Content.License" Path="extension/LICENSE" Addressable="true"/>
 </Assets>
</PackageManifest>'''
content_types = '''<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
 <Default Extension="json" ContentType="application/json"/>
 <Default Extension="js" ContentType="application/javascript"/>
 <Default Extension="md" ContentType="text/markdown"/>
 <Default Extension="bas" ContentType="text/plain"/>
 <Default Extension="png" ContentType="image/png"/>
 <Default Extension="vsixmanifest" ContentType="text/xml"/>
 <Override PartName="/extension/LICENSE" ContentType="text/plain"/>
</Types>'''
files = [ROOT / name for name in ['package.json', 'language-configuration.json', 'README.md', 'CHANGELOG.md', 'LICENSE']]
files.append(ROOT / manifest['icon'])
for folder in ['src', 'syntaxes', 'snippets', 'examples']:
    files.extend(p for p in (ROOT / folder).rglob('*') if p.is_file() and '.ready' not in p.parts)
with zipfile.ZipFile(destination, 'w', zipfile.ZIP_DEFLATED) as archive:
    archive.writestr('extension.vsixmanifest', xml)
    archive.writestr('[Content_Types].xml', content_types)
    for file in sorted(files):
        archive.write(file, 'extension/' + file.relative_to(ROOT).as_posix())
print(destination)
