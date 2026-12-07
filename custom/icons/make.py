#!/usr/bin/env python3
"""Build the editor theme: Lucide icon overrides (ISC license, https://lucide.dev) plus cache-busted CSS.

Usage:
  python3 -I custom/icons/make.py <extracted lucide-static package>   # regenerate icons, then CSS
  python3 -I custom/icons/make.py                                     # CSS only, after editing custom/theme/theme.css
  (get Lucide with: npm pack lucide-static && tar xzf lucide-static-*.tgz)
Then: docker compose up -d --build collabora

Why the CSS step: Collabora serves every static file with max-age=11059200 (~128 days) and an ETag that only
changes with the Collabora version, so browsers keep old icons and CSS for months. branding.css is therefore a
stub that never changes and imports theme.css / icons.css under ?v=<content hash>; icons.css points each icon's
mask at images/<name>.svg?v=<hash>. Every change gets a new URL.
Writes: custom/icons/images/*.svg, custom/theme/icons.css, custom/theme/branding.css.
Icons not listed here keep Collabora's originals.
"""
import hashlib, pathlib, re, sys

COLOR = '#424242'
STROKE = '1.6'

MAP = {
    # quick access / file
    'save': 'save', 'undo': 'undo-2', 'redo': 'redo-2', 'print': 'printer', 'downloadas': 'download',
    'sidebar': 'panel-right', 'repair': 'history', 'signature': 'signature', 'protect': 'lock',
    'setdocumentproperties': 'info', 'about': 'info', 'onlinehelp': 'circle-help', 'keyboardshortcuts': 'keyboard',
    'reportissue': 'bug', 'forumhelp': 'messages-square', 'feedback': 'message-circle', 'latestupdates': 'sparkles',
    'onboardingtour': 'map', 'toggledarktheme': 'moon', 'toggleuimode': 'layout-panel-top', 'fullscreen': 'maximize',
    'collapsenotebookbar': 'chevron-up',
    # clipboard
    'paste': 'clipboard-paste', 'cut': 'scissors', 'copy': 'copy', 'formatpaintbrush': 'paintbrush',
    'setdefault': 'remove-formatting', 'selectall': 'square-dashed-mouse-pointer',
    # font
    'grow': 'a-arrow-up', 'shrink': 'a-arrow-down', 'bold': 'bold', 'italic': 'italic', 'underline': 'underline',
    'strikeout': 'strikethrough', 'subscript': 'subscript', 'superscript': 'superscript', 'spacing': 'move-horizontal',
    'fontdialog': 'type', 'styleapply': 'type', 'editstyle': 'pencil', 'text': 'text-cursor-input',
    # paragraph
    'defaultbullet': 'list', 'defaultnumbering': 'list-ordered', 'outlinebullet': 'list-tree',
    'incrementindent': 'indent-increase', 'decrementindent': 'indent-decrease',
    'leftpara': 'align-left', 'centerpara': 'align-center', 'rightpara': 'align-right', 'justifypara': 'align-justify',
    'paralefttoright': 'pilcrow-right', 'pararighttoleft': 'pilcrow-left', 'controlcodes': 'pilcrow',
    'formattingmarkmenu': 'pilcrow', 'paragraphdialog': 'pilcrow', 'linespacing': 'list-collapse',
    'aligntop': 'align-vertical-justify-start', 'alignvcenter': 'align-vertical-justify-center',
    'alignbottom': 'align-vertical-justify-end', 'wraptext': 'wrap-text', 'togglemergecells': 'table-cells-merge',
    'mergecells': 'table-cells-merge', 'splitcell': 'table-cells-split',
    # insert
    'inserttable': 'table', 'insertgraphic': 'image', 'inserthyperlink': 'link', 'insertsymbol': 'omega',
    'insertpagebreak': 'separator-horizontal', 'insertpageheader': 'panel-top', 'insertpagefooter': 'panel-bottom',
    'headerandfooter': 'panel-top', 'insertpagenumberfield': 'hash', 'insertpagecountfield': 'hash',
    'insertfield': 'braces', 'inserttitlefield': 'heading', 'insertbookmark': 'bookmark', 'insertframe': 'frame',
    'drawchart': 'chart-column', 'basicshapes': 'shapes', 'insertqrcode': 'qr-code', 'insertobjectstarmath': 'sigma',
    'datefield': 'calendar', 'inserttimefield': 'clock', 'insertfootnote': 'superscript', 'insertendnote': 'superscript',
    'insertcaptiondialog': 'captions', 'insertthreadedcomment': 'message-square-plus', 'shownote': 'message-square',
    'showannotations': 'message-square', 'editannotation': 'message-square-text', 'insertsheet': 'sheet',
    'watermark': 'droplet', 'formatcolumns': 'columns-2', 'insertsparkline': 'chart-spline',
    # page layout
    'pagemargin': 'square-dashed', 'orientation': 'rectangle-vertical', 'pagesize': 'file', 'pagedialog': 'file-cog',
    'insertbreak': 'wrap-text', 'hyphenate': 'text-cursor', 'menuprintranges': 'printer-check',
    # table / rows / columns
    'insertrowsbefore': 'between-horizontal-start', 'insertcolumnsbefore': 'between-vertical-start',
    'insertrowsmenu': 'between-horizontal-start', 'insertcolumnsmenu': 'between-vertical-start',
    'deleterows': 'rows-3', 'deletecolumns': 'columns-3', 'deletetable': 'table-2', 'selecttable': 'table-properties',
    'rowheight': 'move-vertical', 'columnwidth': 'move-horizontal', 'freezepanes': 'snowflake',
    'freezepanesrow': 'snowflake', 'freezepanescolumn': 'snowflake', 'setborderstyle': 'square',
    # data / calc
    'datasort': 'arrow-up-down', 'sortascending': 'arrow-up-a-z', 'sortdescending': 'arrow-down-z-a',
    'datafilterautofilter': 'filter', 'datafilterstandardfilter': 'list-filter', 'datafilterremovefilter': 'filter-x',
    'datafilterhideautofilter': 'filter-x', 'removeduplicates': 'copy-minus', 'autosummenu': 'sigma',
    'functiondialog': 'square-function', 'startformula': 'equal', 'calculate': 'calculator',
    'conditionalformatmenu': 'paint-bucket', 'validation': 'shield-check', 'datadatapilotrun': 'table-2',
    'numberformatcurrency': 'banknote', 'numberformatpercent': 'percent', 'numberformatdate': 'calendar',
    'numberformatdecimal': 'decimals-arrow-right', 'numberformatincdecimals': 'decimals-arrow-right',
    'numberformatdecdecimals': 'decimals-arrow-left', 'texttocolumns': 'columns-2', 'definename': 'tag',
    'group': 'group', 'ungroup': 'ungroup', 'showdetail': 'plus', 'hidedetail': 'minus',
    'dataarearefresh': 'refresh-cw', 'updateall': 'refresh-cw',
    # review
    'spellcheck': 'spell-check', 'spelldialog': 'spell-check', 'autospellcheck-on': 'spell-check',
    'autospellcheck-off': 'spell-check', 'thesaurusdialog': 'book-open', 'wordcountdialog': 'file-text',
    'trackchanges': 'file-diff', 'showtrackedchanges': 'file-diff', 'acceptchanges': 'check-check',
    'accepttrackedchangetonext': 'check', 'rejecttrackedchangetonext': 'x', 'comparedocuments': 'git-compare',
    'languagemenu': 'languages',
    # objects
    'crop': 'crop', 'fliphorizontal': 'flip-horizontal-2', 'flipvertical': 'flip-vertical-2',
    'transformdialog': 'move', 'sendtoback': 'send-to-back', 'objectforwardone': 'bring-to-front',
    'setbrightness': 'sun', 'setcontrast': 'contrast',
    # view / navigation / search
    'navigator': 'compass', 'multipageview': 'book-open', 'zoomin': 'zoom-in', 'zoomout': 'zoom-out',
    'zoomreset': 'scan-search', 'recsearch': 'search', 'searchdialog': 'search', 'searchreplace': 'replace',
    'searchnext': 'chevron-down', 'searchprev': 'chevron-up', 'prev': 'chevron-left', 'next': 'chevron-right',
    'prevrecord': 'chevron-left', 'nextrecord': 'chevron-right', 'firstrecord': 'chevrons-left',
    'lastrecord': 'chevrons-right', 'togglegridhorizontal': 'grid-3x3', 'printgrid': 'grid-3x3',
    # color pickers: the chosen color is a separate .selected-color bar under the icon
    'fontcolor': 'baseline', 'color': 'baseline', 'backcolor': 'highlighter', 'fillcolor': 'paint-bucket',
    'xlinecolor': 'pen-line',
    # writer extras
    'addcitationnote': 'quote', 'addeditbibliography': 'book-marked', 'aligncenter': 'align-horizontal-justify-center',
    'aligndown': 'arrow-down-to-line', 'alignmiddle': 'align-vertical-justify-center', 'alignup': 'arrow-up-to-line',
    'arrangemenu': 'layers', 'autocorrectdlg': 'wand-sparkles', 'autoformat': 'wand', 'onlineautoformat': 'wand',
    'behindobject': 'layers-2', 'chapternumberingdialog': 'list-ordered', 'linenumberingdialog': 'list-ordered',
    'checkbox': 'square-check', 'comparechanges': 'git-compare', 'contentcontrolproperties': 'settings-2',
    'dataranges': 'table-properties', 'diagramarea': 'chart-area', 'diagramaxisx': 'move-horizontal',
    'diagramaxisy': 'move-vertical', 'diagramdata': 'sheet', 'diagramtype': 'chart-pie', 'diagramwall': 'square',
    'distributecolumns': 'columns-3', 'distributerows': 'rows-3', 'editregion': 'square-pen', 'entergroup': 'log-in',
    'leavegroup': 'log-out', 'entirecolumn': 'rectangle-vertical', 'entirecell': 'square', 'fontheight': 'a-large-small',
    'fontworkalignmentfloater': 'align-center', 'fontworkpropertypanel': 'pen-tool', 'footnotedialog': 'superscript',
    'formatbulletsmenu': 'list', 'formatgroup': 'group', 'formatline': 'pen-line', 'formatmenu': 'paintbrush-vertical',
    'formatselection': 'settings-2', 'formproperties': 'clipboard-list', 'fromrow': 'arrow-down-to-line',
    'iconviewexpander': 'chevron-down', 'insertauthoritiesentry': 'scale', 'insertcanvasslide': 'layout-template',
    'insertcontentcontrol': 'text-cursor-input', 'insertdropdowncontentcontrol': 'square-chevron-down',
    'insertmenutitles': 'heading', 'insertpicturecontentcontrol': 'image-plus', 'insertreferencefield': 'link-2',
    'insertsection': 'rows-2', 'insertmultiindex': 'list-tree', 'leftindent': 'indent-increase', 'legend': 'list',
    'togglelegend': 'list', 'line': 'slash', 'linestyle': 'minus', 'objectalignleft': 'align-start-vertical',
    'objectalignright': 'align-end-vertical', 'overflow-morebutton': 'ellipsis', 'pagewidth': 'move-horizontal',
    'reinstatetrackedchange': 'rotate-ccw', 'securitylabel': 'shield', 'selectwidth': 'move-horizontal',
    'serveraudit': 'shield-check', 'setgraphtransparency': 'blend', 'setminimalcolumnwidth': 'move-horizontal',
    'setminimalrowheight': 'move-vertical', 'setoptimalcolumnwidth': 'move-horizontal', 'showboundaries': 'square-dashed',
    'showresolvedannotations': 'message-square-dot', 'sidebardeck.a11ycheckdeck': 'accessibility',
    'splittable': 'table-cells-split', 'tablemenu': 'table', 'tablestyle': 'table-2', 'tablestylesettings': 'settings-2',
    'themedialog': 'palette', 'addtheme': 'palette', 'titlepagedialog': 'file-text', 'togglegridvertical': 'grid-3x3',
    'unlinkcitation': 'unlink', 'unsetcellsreadonly': 'lock-open', 'updatecurindex': 'refresh-cw',
    'verticaltext': 'move-down', 'view3d': 'box', 'wrapideal': 'wrap-text', 'wrapon': 'wrap-text',
    'wrapoff': 'align-justify', 'wrapthrough': 'layers', 'wrapleft': 'align-left', 'wrapright': 'align-right',
    'statusbarnotesmode': 'notebook-pen', 'notesmode': 'notebook-pen', 'insertbookmark': 'bookmark',
    # calc extras
    'addname': 'tag', 'cancel': 'x', 'ok': 'check', 'columnrowhighlight': 'crosshair',
    'convertcalctabletorange': 'table-2', 'convertformulatovalue': 'hash', 'datafilterspecialfilter': 'list-filter',
    'dateandtimefunctionsmenu': 'calendar-clock', 'definedbname': 'database', 'selectdb': 'database',
    'delete': 'trash-2', 'deleteallnotes': 'message-square-x', 'deletenote': 'message-square-x',
    'deletepivottable': 'table-2', 'deletesparklinemenu': 'trash-2', 'editsparklinemenu': 'chart-spline',
    'exitsheetview': 'log-out', 'financialfunctionsmenu': 'banknote', 'formatcelldialog': 'square-pen',
    'goalseekdialog': 'target', 'groupsparklines': 'group', 'ungroupsparklines': 'ungroup',
    'logicalfunctionsmenu': 'git-branch', 'lookupandreffunctionsmenu': 'search', 'mathandtrigfunctionsmenu': 'pi',
    'menu20statistic': 'chart-bar', 'morefunctionsmenu': 'square-function', 'newsheetview': 'eye',
    'selectsheetview': 'eye', 'show': 'eye', 'removesheetview': 'eye-off', 'recalcpivottable': 'refresh-cw',
    'renametable': 'pencil', 'resizecalctable': 'scaling', 'sheetlist': 'list', 'solverdialog': 'calculator',
    'tabledesign': 'table-2', 'textfunctionsmenu': 'type',
    # impress extras
    'animationeffects': 'sparkles', 'customanimation': 'sparkles', 'applytoallslides': 'copy-check',
    'assignlayout': 'layout-template', 'changelayout': 'layout-template', 'bezier_unfilled': 'spline',
    'changebezier': 'spline', 'cleanupdeck': 'eraser', 'closemasterview': 'x', 'connectorlines': 'git-commit-horizontal',
    'deletepage': 'trash-2', 'distributehorzcenter': 'align-horizontal-distribute-center',
    'distributehorzdistance': 'align-horizontal-space-between', 'distributehorzleft': 'align-horizontal-distribute-start',
    'distributehorzright': 'align-horizontal-distribute-end', 'distributevertbottom': 'align-vertical-distribute-end',
    'distributevertcenter': 'align-vertical-distribute-center', 'distributevertdistance': 'align-vertical-space-between',
    'distributeverttop': 'align-vertical-distribute-start', 'duplicatepage': 'copy-plus', 'followpresentation': 'cast',
    'fullscreen-presentation': 'presentation', 'presentation': 'presentation', 'presentation-currentslide': 'play',
    'presentinwindow': 'app-window', 'griduse': 'grid-2x2-check', 'gridvisible': 'grid-3x3', 'hideslide': 'eye-off',
    'showslide': 'eye', 'insertdatefieldvar': 'calendar', 'inserttimefieldvar': 'clock', 'insertmultimedia': 'film',
    'insertpage': 'file-plus', 'insertpagefield': 'hash', 'insertpagesfield': 'hash', 'insertpagetitlefield': 'heading',
    'masterslide': 'layout-dashboard', 'pagesetup': 'file-cog', 'pictureeffectsmenu': 'image',
    'renamemasterpage': 'pencil', 'selectbackground': 'image', 'shadowed': 'square-stack',
    'slidechangewindow': 'arrow-right-left', 'slidesize': 'ratio',
}
# Status bar icons use plain names, not lc_*.
PLAIN = {'minus': 'minus', 'plus': 'plus', 'zoomreset': 'scan-search', 'statusbarmenu': 'menu', 'pagewidth': 'move-horizontal',
         'statusbarnotesmode': 'notebook-pen'}


def convert(svg):
    svg = re.sub(r'<!--.*?-->\s*', '', svg, flags=re.S)
    svg = re.sub(r'\s*class="[^"]*"', '', svg)
    return svg.replace('currentColor', COLOR).replace('stroke-width="2"', f'stroke-width="{STROKE}"')


def h(data):
    return hashlib.sha1(data.encode()).hexdigest()[:10]


def main():
    here = pathlib.Path(__file__).parent
    out, theme = here / 'images', here.parent / 'theme'
    out.mkdir(exist_ok=True)
    if len(sys.argv) > 1:
        src = pathlib.Path(sys.argv[1]) / 'icons'
        jobs = [(f'lc_{k}.svg', v) for k, v in MAP.items()] + [(f'{k}.svg', v) for k, v in PLAIN.items()]
        missing = [v for _, v in jobs if not (src / f'{v}.svg').exists()]
        assert not missing, f'not in this Lucide version: {sorted(set(missing))}'
        for name, lucide in jobs:
            (out / name).write_text(convert((src / f'{lucide}.svg').read_text()))
        print(f'wrote {len(jobs)} icons to {out}')

    rules = [f'img.icon-maskable[src$="/images/{f.name}"] {{ --icon-url: url("images/{f.name}?v={h(f.read_text())}") !important; }}'
             for f in sorted(out.glob('*.svg'))]
    icons_css = '/* Generated by custom/icons/make.py: cache-busted icon URLs. Do not edit. */\n' + '\n'.join(rules) + '\n'
    (theme / 'icons.css').write_text(icons_css)
    theme_css = (theme / 'theme.css').read_text()
    (theme / 'branding.css').write_text(
        '/* Generated by custom/icons/make.py. Edit theme.css instead; see make.py for why this file is a stub. */\n'
        f'@import url("yo-theme.css?v={h(theme_css)}");\n'
        f'@import url("yo-icons.css?v={h(icons_css)}");\n')
    print(f'wrote {len(rules)} icon rules and branding.css')


if __name__ == '__main__':
    main()
