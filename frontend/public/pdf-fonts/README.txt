Vocab Print fonts are modified Noto Sans SC, TC, JP and KR from Google Fonts.
Upstream: https://github.com/google/fonts/tree/main/ofl
License: OFL.txt (SIL Open Font License 1.1)

Original variable TTFs and SHA-256 hashes:
notosanssc/NotoSansSC[wght].ttf a3041811a78c361b1de50f953c805e0244951c21c5bd412f7232ef0d899af0da
notosanstc/NotoSansTC[wght].ttf 864727d210d54f2537bbe23b3a839436c3992af72de9322af5270897246bd44f
notosansjp/NotoSansJP[wght].ttf c2f3b4d463500a2ddcd3849cded1fceeb9fd6d1c32e6cbecd568453ba50fc68f
notosanskr/NotoSansKR[wght].ttf 194018e6b2b293a7964f037b25c0249ce1418bc9ab3c971060a03aa57861e252

The packaged files use static weight 400. In SC, TC, JP, KR order, each
additional face retains only code points missing from the earlier faces.
FontTools layout features are omitted, and family/full and PostScript
names are changed to Vocab Print [region] and VocabPrint-[region].
Glyph data is padded to an even byte boundary (glyf.padding = 2) so
fontkit's small PDF subsets can use the short TrueType loca format.
The resulting TTFs are gzip-compressed as independent assets. The worker
inflates a face as needed and embeds only the glyphs drawn into the PDF.
