"use client";













/*!
 * MR Office - https://mroffice.ai
 * Copyright (C) 2026 MRNote. SPDX-License-Identifier: AGPL-3.0-only
 * Licensed under the GNU AGPL v3 with the additional terms in NOTICE.md.
 */
import { OfficeLineEndsPicker } from "@/components/office-ribbon/OfficeLineEndsPicker";
import type { OfficeLineEndsState } from "@/lib/office-line-ends";
import { useCallback, useMemo, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";

import {
  OfficeHomeCommand,
  OfficeHomeCommandRow,
  OfficeHomeCommandStack,
  OfficeHomeMenuTrigger,
  OfficeHomeRibbonGroup,
  OfficeHomeSplitLayout,
} from "@/components/office-ribbon/OfficeHomeRibbon";
import {
  OfficeShapeFormatTab,
  type OfficeShapeEffect,
  type OfficeShapeFormatAdapter,
  type OfficeShapeFormatLabels,
} from "@/components/office-ribbon/OfficeShapeFormatTab";
import { OfficeColorPalettePanel, type OfficeColorPalettePanelProps } from "@/components/office-ribbon/OfficeColorPalettePanel";
import { PresentationGraphicStyleGallery } from "@/components/notebook/contents/ribbon/PresentationGraphicStyleGallery";
import { OfficeOutlineMenuContent } from "@/components/office-ribbon/OfficeOutlineMenuContent";
import { OfficePictureMenuIcon } from "@/components/office-ribbon/icons/OfficePictureMenuIcon";
import {
  OFFICE_GRAPHIC_OUTLINE_DASHES,
  officeGraphicOutlineDash,
  officeGraphicOutlineWeightPt,
  officeGraphicPaint,
  withOfficeGraphicOutlineDash,
  withOfficeGraphicOutlineWeight,
  withOfficeGraphicPaint,
  withOfficeGraphicStyle,
  type OfficeGraphicOutlineDash,
} from "@/lib/presentation-office-graphic-paint";
import { presentationThemeGridColors } from "@/lib/presentation-theme-color-binding";
import { defaultPresentationTheme } from "@/lib/presentation-theme";
import { pictureView } from "@/lib/mrnote-workspace/whiteboard/ppt/picture";
import type { PresentationBlock, PresentationImageBlock } from "@/components/console/editor/native-document/documentCommands";
import type { OfficeShapePreset } from "@/lib/office-shape-catalog";
import { rememberCanvasColor, useCanvasRecentColors } from "@/lib/mrnote-workspace/whiteboard/recent-colors";
import { CanvasColorPalette } from "./CanvasColorPalette";
import { boardRichTextSelection, subscribeBoardRichText } from "./BoardRichText";
import { runFormatsAt } from "@/lib/mrnote-workspace/whiteboard/text-runs";
import { RibbonParts, type RibbonPart } from "./RibbonParts";
import { QuickBar, QuickButton, QuickChoices, QuickFold, QuickMenu, QuickSeparator, QuickSwatch } from "./BoardQuickBar";
import { OfficeShapeCatalogPanel } from "@/components/office-ribbon/OfficeShapeCatalogPanel";
import { PresentationConvertToSmartArtMenu } from "@/components/notebook/contents/presentation/PresentationConvertToSmartArtMenu";
import { presentationBlockConvertsToSmartArt } from "@/lib/presentation-convert-to-smartart";
import { isTextBlock } from "@/lib/mrnote-workspace/whiteboard/ppt/block-element";
import { deckTextList, deckTextView, type DeckTextListCommand } from "@/lib/mrnote-workspace/whiteboard/ppt/text-box";
import { OfficeListGalleryMenuContent, OfficeListGalleryPreview, OfficeListGalleryTile } from "@/components/office-ribbon/OfficeListGallery";
import { POWERPOINT_BULLET_LIBRARY, powerPointNumberLibrary } from "@/lib/presentation-bullet-library";
import { OfficePictureStyleGallery } from "@/components/office-ribbon/OfficePictureStyleGallery";
import { OfficePictureCropAspectRatioMenu } from "@/components/office-ribbon/OfficePictureCropAspectRatioMenu";
import { PICTURE_CROP_ASPECT_RATIOS } from "@/lib/presentation-crop-group";
import type { OfficePictureStyleId } from "@/lib/office-picture-styles/catalog";
import {
  pictureFormat,
  type PictureFormat,
} from "@/lib/mrnote-workspace/whiteboard/image-format";
import {
  OfficeSmartArtDesignTab,
  type OfficeSmartArtDesignTabDiagram,
} from "@/components/office-ribbon/OfficeSmartArtDesignTab";
import {
  useOfficeSmartArtDesignLabels,
  useOfficeSmartArtPlaceholders,
} from "@/components/office-ribbon/officeSmartArtPlaceholders";
import { canonicalSmartArtKind } from "@/lib/office-smartart/catalog";
import type { SmartArtKind } from "@/lib/office-smartart/model";
import type { SmartArtStyleId } from "@/lib/office-smartart/styles-model";
import {
  requestSmartArtIndent,
  smartArtColorsPatch,
  smartArtItemPaints,
  smartArtNodeOpApplies,
  smartArtNodePainted,
  smartArtNodesAfter,
  smartArtPaint,
  type SmartArtNodeOp,
  type SmartArtTreeNode,
} from "@/lib/mrnote-workspace/whiteboard/smartart-format";
import { OfficeSemanticIcon } from "@/components/office-ribbon/icons/OfficeSemanticIcon";
import { RibbonFontFamilyPicker } from "@/components/office-ribbon/RibbonFontFamilyPicker";
import { RibbonValueCombobox } from "@/components/office-ribbon/RibbonValueCombobox";
import {
  officeFontSizeOptions,
  parseOfficeFontSizeInput,
} from "@/components/office-ribbon/officeFontSizeCatalog";
import { OFFICE_FONT_FAMILY_VALUES } from "@/components/office-ribbon/officeTypographyCatalog";
import { CJK_FONT_FAMILY_VALUES } from "@/components/console/editor/extensions/TextStyling";
import { DocsHomeIcon } from "@/components/console/editor/DocumentHomeRibbonIcons";
import {
  DropdownMenu,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { RibbonDropdownMenuContent as DropdownMenuContent, RibbonDropdownMenuSubContent } from "@/components/office-ribbon/CupertinoRibbonMenu";
import { STICKY_COLORS, type BoardElement } from "@/lib/mrnote-workspace/whiteboard/model";
import {
  TEXT_EFFECTS,
  effectiveFaces,
  textBoxFormat,
  wordArtStylePatch,
  type TextBoxPatch,
  type TextEffect,
} from "@/lib/mrnote-workspace/whiteboard/text-format";
import {
  alignApplies,
  type AlignAction,
  type RotateAction,
  type ZOrderAction,
} from "@/lib/mrnote-workspace/whiteboard/arrange";
import {
  CANVAS_SHAPE_STYLES,
  shapeFormat,
  shapeStylePatch,
  type ShapeEffect,
  type ShapePatch,
} from "@/lib/mrnote-workspace/whiteboard/shape-format";

import styles from "./whiteboard.module.css";

const FONT_SIZES = officeFontSizeOptions("powerpoint");
const LINE_SPACINGS = [1, 1.15, 1.5, 2, 2.5, 3] as const;
/** CSS px per point: the board keeps a text box's size in px, the ribbon says it in points as Office does. */
const PX_PER_PT = 4 / 3;

interface Props {
   
  lineEnds?: { value: OfficeLineEndsState | null; onChange(next: OfficeLineEndsState): void; /** the Lines row's shape they all are now */ kind?: string };
  /** What the selection is: text boxes, shapes or SmartArt (each part its own; a mixed selection keeps the bar). */
  kind: "text" | "shape" | "smartart" | "ink" | "image" | "sticky" | "graphic";
  /** The selected shapes: Shape Format > Edit Shape > Change Shape (PowerPoint's: the deck's conversion). */
  onChangeShape?(preset: OfficeShapePreset): void;
  /** A deck SmartArt: SmartArt Design > Convert to Shapes / to Text (PowerPoint's). */
  onSmartArtConvert?(target: "shapes" | "text"): void;
  /** One text box or shape with words in it: Home > Paragraph > Convert to SmartArt (to this catalog layout). */
  onConvertToSmartArt?(layoutId: string): void;
  /** A deck text box: Paragraph's Bullets, Numbering and list level (PowerPoint's Home, the deck's writers). */
  onTextList?(command: DeckTextListCommand): void;
  /** The deck block Convert to SmartArt would act on (the one selected, ungrouped, unlocked block), if any. */
  convertToSmartArtSource?: PresentationBlock | null;
  /** An icon: Graphics Format > Convert to Shape (its pieces as freeform shapes, the deck's rule). */
  onGraphicConvert?(): void;
  /** An icon (PowerPoint's SVG graphic: Graphics Format): an edit of each selected graphic's block, one undo step. */
  onGraphic?(edit: (block: PresentationImageBlock) => PresentationImageBlock | null): void;
  /** Ink: Pens (every stroke of the selected ink a colour or a width) and Convert (Ink to Shape / Text / Math). */
  onInkStyle?(change: { color?: string; width?: number }): void;
  onInkConvert?(mode: "shape" | "text" | "math"): void;
  /** A picture: Crop (its crop handles on the picture), shown now or not. */
  cropping?: boolean;
  onCropMode?(): void;
  /** A picture: Crop > Aspect Ratio (width / height), or null to show the whole picture again. */
  onCropToRatio?(ratio: number | null): void;
  /** Ink: what the last Convert said (the handwriting not read, no shape in it), if anything. */
  inkNotice?: string | null;
  /** The SmartArt whose text pane (its outline) is open, if one is. */
  textPaneOpen?: boolean;
  /** Show / Hide Text Pane: the one selected SmartArt's outline. */
  onToggleTextPane?(): void;
  /** A selected SmartArt's one shape (its outline item), when a second click picked it; null: the graphic. */
  smartArtItem?: number | null;
  /** A SmartArt's tree written anew, and the shape selected after (null: the graphic). */
  onSmartArtNodes?(nodes: SmartArtTreeNode[], item: number | null): void;
  /** The text box being written in, if one is: the ribbon shows the format of its words selected. */
  editingId?: string | null;
  /** Arrange > Selection Pane: opens (or closes) the canvas's pane. */
  onSelectionPane?(): void;
  /** Alt Text: the pane for the one selected thing (open: it is showing). */
  altTextOpen: boolean;
  onAltText(): void;
  /** The selected elements (all of `kind`). */
  elements: readonly BoardElement[];
  editable: boolean;
  /** Writes the same data patch on every selected element (one undo step). */
  onPatch(patch: TextBoxPatch | ShapePatch | Record<string, unknown>): void;
  /** Writes each selected element its own patch (a style's line keeps each shape's dash), one undo step. */
  onPatchEach(
    patch: (element: BoardElement) => TextBoxPatch | ShapePatch,
  ): void;
  /** Edit Text: the one selected shape's words. */
  onEditText(): void;
   
  arrange: {
    zOrder(action: ZOrderAction): void;
    align(action: AlignAction): void;
    rotate(action: RotateAction): void;
    size(axis: "width" | "height", value: number, keepAspect: boolean): void;
    lock(on: boolean): void;
    group(): void;
    ungroup(): void;
  };
  /** Group > Regroup (PowerPoint's): offered when the selection was last taken out of a group this session. */
  regroup?(): void;
  /** Some of the selection is in a group (Ungroup applies). */
  grouped: boolean;
  /** The commands the small bar had (kept until their own groups come). */
  onFront(): void;
  onBack(): void;
  onDelete(): void;
  /** Where it stands: centred on this x, its foot this far from the window's bottom (above the creating dock). */
  anchor?: { left: number; offset: number; bottom: number; width: number } | null;
  motionState?: "open" | "closed";
  

  compact?: boolean;
}

/** The person's choice of the full ribbon over the compact bar, for this visit (kept across selections). */
let fullRibbonChosen = false;
const QUICK_KINDS: ReadonlySet<string> = new Set(["shape", "sticky", "text", "image", "smartart"]);
const QUICK_FONT_SIZES = [10, 12, 14, 16, 18, 20, 24, 28, 32, 40, 48, 64] as const;
const QUICK_WEIGHTS_PT = [0.5, 1, 1.5, 2.25, 3, 4.5, 6] as const;

/** A CSS family list's first family, as a menu names it ('"Times New Roman", Times, serif' -> Times New Roman). */
function familyName(stack: string): string {
  return (stack.split(",")[0] ?? stack).trim().replace(/^["']|["']$/g, "");
}

/** The canvas's theme colours (it is a deck on PowerPoint's new-deck theme, the Office theme: CanvasBlock). */
const CANVAS_THEME_GRID = presentationThemeGridColors(defaultPresentationTheme());



function CanvasRibbonPalette(props: OfficeColorPalettePanelProps) {
  const recents = useCanvasRecentColors();
  return (
    <OfficeColorPalettePanel
      {...props}
      recents={recents}
      onPick={(color) => {
        rememberCanvasColor(color);
        props.onPick(color);
      }}
    />
  );
}

export function BoardRibbon(props: Props) {
  const t = useTranslations("console-notebooks");
  const { editable, onPatch, kind } = props;
  // a deck text box is read as a canvas text box (its Font and Paragraph as Home reads them: ppt/text-box, P5)
  const elements = useMemo(
    () => (kind === "text" ? props.elements.map((element) => (isTextBlock(element) ? deckTextView(element) : element)) : props.elements),
    [kind, props.elements],
  );
  const [fontColorOpen, setFontColorOpen] = useState(false);
  // what is being typed in a size box (the box shows the size in force otherwise): a box held to the value in force
  
  const [sizeDraft, setSizeDraft] = useState<{ box: string; text: string } | null>(null);
  const sizeBox = (box: string, inForce: string) => ({
    value: sizeDraft?.box === box ? sizeDraft.text : inForce,
    onDraftChange: (text: string) => setSizeDraft({ box, text }),
    onFocusChange: (focused: boolean) => {
      if (!focused) setSizeDraft((now) => (now?.box === box ? null : now));
    },
  });
  const [fullChosen, setFullChosen] = useState(fullRibbonChosen);
  const chooseFull = (next: boolean) => {
    fullRibbonChosen = next;
    setFullChosen(next);
  };
  // centred on the canvas (beside the sidebar), never wider than the canvas: a wide selection's ribbon scrolls
  // sideways inside it instead of running under the sidebar or past the window's edge
  const ribbonPlace: CSSProperties | undefined = props.anchor
    ? {
        left: props.anchor.left,
        bottom: props.anchor.bottom,
        ["--ribbon-offset" as string]: `${props.anchor.offset}px`,
        
        // the font name and Bold were cut off under it), the groups that do not fit fold (RibbonParts)
        
        maxWidth: `${Math.min(900, Math.max(240, props.anchor.width - 32))}px`,
      }
    : undefined;
  const smartArtLabels = useOfficeSmartArtDesignLabels();
  const canvasRecents = useCanvasRecentColors();
  const smartArtPlaceholders = useOfficeSmartArtPlaceholders();
  // Home > Paragraph > Convert to SmartArt (PowerPoint's gallery of the layouts it offers for slide text; the deck's
  // own menu): one text box or shape with words in it, not part of a group (P5)
  const convertTarget = editable && props.onConvertToSmartArt ? props.convertToSmartArtSource : null;
  const canConvertToSmartArt = Boolean(convertTarget && presentationBlockConvertsToSmartArt(convertTarget));
  const convertToSmartArt: ReactNode = props.onConvertToSmartArt ? (
    <PresentationConvertToSmartArtMenu
      labels={{
        command: t("presentation.home.convertToSmartArt"),
        tooltip: t("presentation.home.convertToSmartArtTip"),
        more: t("presentation.home.convertToSmartArtMore"),
        unavailable: t("presentation.home.convertToSmartArtUnavailable"),
        layoutName: (office: string) => t(`presentation.convertToSmartArt.layout.${office}` as "presentation.convertToSmartArt.layout.process1"),
        categoryLabel: (category: string) => t(`toolbar.smartArtCategory_${category}` as "toolbar.smartArtCategory_list"),
        catalogLayoutName: (layoutId: string) => t(`toolbar.smartArtLayoutName_${layoutId}` as "toolbar.smartArtLayoutName_basic-list"),
        catalogLayoutDescription: (layoutId: string) => t(`toolbar.smartArtLayoutDesc_${layoutId}` as "toolbar.smartArtLayoutDesc_basic-list"),
      }}
      disabled={!canConvertToSmartArt}
      disabledReason={canConvertToSmartArt ? undefined : t("presentation.home.convertToSmartArtNeedsText")}
      placeholders={smartArtPlaceholders}
      onConvert={(layoutId) => {
        if (canConvertToSmartArt) props.onConvertToSmartArt?.(layoutId);
      }}
    />
  ) : null;
  // Paragraph's Bullets ▾, Numbering ▾, Decrease / Increase List Level (PowerPoint's Home; the deck's list libraries
  // and writers, on a deck text box selected whole: ppt/text-box, P5)
  const locale = useLocale();
  const numberLibrary = useMemo(() => powerPointNumberLibrary(locale), [locale]);
  const listSource = kind === "text" && props.onTextList && props.elements.length === 1 && isTextBlock(props.elements[0]) ? props.elements[0]! : null;
  const list = listSource ? deckTextList(listSource, numberLibrary) : null;
  const listOff = !editable || !list;
  const textList = (command: DeckTextListCommand) => {
    if (!listOff) props.onTextList?.(command);
  };
  const listControls: ReactNode = props.onTextList ? (
    <>
      {(["bullet", "number"] as const).map((which) => (
        <OfficeHomeSplitLayout
          key={which}
          testId={`whiteboard-ribbon-${which === "bullet" ? "bullets" : "numbering"}-split`}
          primary={
            <OfficeHomeCommand
              active={list?.kind === "mixed" ? "mixed" : list?.kind === which}
              disabled={listOff}
              icon={<DocsHomeIcon name={which === "bullet" ? "bulletList" : "numberedList"} size={16} />}
              label={t(which === "bullet" ? "presentation.home.bullets" : "presentation.home.numbering")}
              onClick={() => textList({ kind: "toggle", list: which })}
              testId={`whiteboard-ribbon-${which === "bullet" ? "bullets" : "numbering"}`}
              variant="icon"
            />
          }
          trigger={
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <OfficeHomeMenuTrigger
                  variant="icon"
                  className="note-editor-office-toolbar__split-chevron"
                  disabled={listOff}
                  icon={<OfficeSemanticIcon semanticId="menu.chevron.down" size={12} />}
                  label={t(which === "bullet" ? "toolbar.bulletListStyleMenu" : "toolbar.numberedListStyleMenu")}
                  testId={`whiteboard-ribbon-${which === "bullet" ? "bullet" : "number"}-style`}
                />
              </DropdownMenuTrigger>
              <OfficeListGalleryMenuContent
                variant={which === "bullet" ? "bullets" : "numbering"}
                heading={t(which === "bullet" ? "toolbar.bulletLibrary" : "toolbar.numberingLibrary")}
              >
                <OfficeListGalleryTile
                  active={list?.kind === "none"}
                  columns={which === "bullet" ? 6 : 3}
                  label={t("toolbar.listNone")}
                  onSelect={() => textList({ kind: "none" })}
                  preview={<span aria-hidden>∅</span>}
                  testId={`whiteboard-ribbon-${which === "bullet" ? "bullet" : "number"}-none`}
                />
                {(which === "bullet" ? POWERPOINT_BULLET_LIBRARY : numberLibrary).map((item) => (
                  <OfficeListGalleryTile
                    key={item.id}
                    active={list?.kind === which && list.itemId === item.id}
                    columns={which === "bullet" ? 6 : 3}
                    label={t(`presentation.bulletsLibrary.${item.id}` as "presentation.bulletsLibrary.arrow")}
                    onSelect={() => textList({ kind: "item", item })}
                    preview={
                      which === "bullet" ? (
                        <span aria-hidden className="note-editor-bullet-glyph-sample" style={{ fontSize: 23 }}>
                          {item.preview}
                        </span>
                      ) : (
                        <OfficeListGalleryPreview markers={item.preview.split(" ")} />
                      )
                    }
                    testId={`whiteboard-ribbon-${which === "bullet" ? "bullet" : "number"}-${item.id}`}
                  />
                ))}
              </OfficeListGalleryMenuContent>
            </DropdownMenu>
          }
        />
      ))}
      <OfficeHomeCommand
        disabled={listOff}
        icon={<DocsHomeIcon name="outdent" size={16} />}
        label={t("toolbar.indentDecrease")}
        onClick={() => textList({ kind: "indent", delta: -1 })}
        testId="whiteboard-ribbon-indent-decrease"
        variant="icon"
      />
      <OfficeHomeCommand
        disabled={listOff}
        icon={<DocsHomeIcon name="indent" size={16} />}
        label={t("toolbar.indentIncrease")}
        onClick={() => textList({ kind: "indent", delta: 1 })}
        testId="whiteboard-ribbon-indent-increase"
        variant="icon"
      />
    </>
  ) : null;
  // no font set: the faces the box draws with now (its Latin and its CJK face), as PowerPoint shows the theme's font
  const defaultFaces = useMemo(() => {
    const node = elements[0]
      ? document.querySelector(`[data-board-id="${elements[0].id}"]`)
      : null;
    if (!node) return "";
    const faces = effectiveFaces(getComputedStyle(node).fontFamily);
    return faces.cjk && faces.cjk !== faces.latin
      ? `${faces.latin} · ${faces.cjk}`
      : faces.latin;
  }, [elements]);
  const sameBox = (index: 2 | 3) =>
    elements.every(
      (each) =>
        Math.round(each.xywh[index]) ===
        Math.round(elements[0]?.xywh[index] ?? 0),
    );
  const keepAspect =
    elements.length > 0 &&
    elements.every((each) => each.data.lock_aspect === true);
  const locked =
    elements.length > 0 && elements.every((each) => each.data.lock === true);
  const shapes = useMemo(
    () => (kind === "shape" ? elements.map(shapeFormat) : []),
    [elements, kind],
  );
  const shape = shapes[0];
  const sameShape = <K extends keyof NonNullable<typeof shape>>(key: K) =>
    shapes.every(
      (each) => JSON.stringify(each[key]) === JSON.stringify(shape?.[key]),
    );
  // writing in one text box: the format of the words selected (or the caret's), as PowerPoint's ribbon reads it
  const editingId = props.editingId && elements.length === 1 && elements[0]!.id === props.editingId ? props.editingId : null;
  const written = useSyncExternalStore(
    useCallback((watcher: () => void) => (editingId ? subscribeBoardRichText(editingId, watcher) : () => undefined), [editingId]),
    () => (editingId ? boardRichTextSelection(editingId) : null),
    () => null,
  );
  const formats = useMemo(
    () => (written && elements[0] ? runFormatsAt(written.runs, written.start, written.end, textBoxFormat(elements[0])) : elements.map(textBoxFormat)),
    [elements, written],
  );
  const first = formats[0];
  const same = <K extends keyof (typeof formats)[number]>(key: K) =>
    formats.every((each) => each[key] === first?.[key]);
  const disabled = !editable || !first;
  const sizePt =
    first && same("sizePx")
      ? Math.round((first.sizePx / PX_PER_PT) * 2) / 2
      : null;
  const latin = OFFICE_FONT_FAMILY_VALUES.filter(
    (family) => !(CJK_FONT_FAMILY_VALUES as readonly string[]).includes(family),
  );

  const paletteLabels = {
    themeColors: t("spreadsheet.themeColors"),
    standardColors: t("spreadsheet.standardColors"),
    recentColors: t("spreadsheet.recentColors"),
    moreColors: t("spreadsheet.moreColors"),
    noFill: t("presentation.home.noFill"),
  };

  const labels: OfficeShapeFormatLabels = {
    insertShapes: t("presentation.ui.shapeFormat.insertShapes"),
    shapes: t("presentation.shapeGallery.label"),
    editShape: t("presentation.ui.shapeFormat.editShape"),
    changeShape: t("presentation.changeShape"),
    editPoints: t("presentation.ui.shapeFormat.editPoints"),
    editPointsReason: t("presentation.ui.shapeFormat.noSingleOutline"),
    textBox: t("presentation.addTextBox"),
    textBoxHorizontal: t("presentation.insert.drawHorizontalTextBox"),
    textBoxVertical: t("toolbar.textBox.vertical"),
    shapeStyles: t("presentation.home.shapeStyles"),
    moreShapeStyles: t("presentation.home.shapeStyles"),
    previousStyles: t("presentation.ui.shapeFormat.previousStyles"),
    nextStyles: t("presentation.ui.shapeFormat.nextStyles"),
    shapeFill: t("presentation.shapeFormatFill"),
    fill: t("presentation.ui.shapeFormat.fill"),
    shapeOutline: t("presentation.shapeFormatOutline"),
    outline: t("presentation.ui.shapeFormat.outline"),
    shapeEffects: t("toolbar.shapeEffects"),
    effects: t("toolbar.shapeEffects"),
    effect: (effect) =>
      t(
        `toolbar.shapeFormatOption.effect.${effect}` as "toolbar.shapeFormatOption.effect.none",
      ),
    outlineLine: t("presentation.ui.shapeFormat.outlineLine"),
    arrows: t("officeArrows.arrows"),
    weight: t("presentation.home.lineWeight"),
    lineStyle: t("presentation.home.dashes"),
    lineStyleOption: (style) =>
      t(
        `presentation.shapeOutlineStyle.${style}` as "presentation.shapeOutlineStyle.solid",
      ),
    wordArtStyles: t("presentation.ui.shapeFormat.wordArtStyles"),
    moreWordArtStyles: t("presentation.ui.shapeFormat.moreWordArtStyles"),
    textFill: t("presentation.ui.shapeFormat.textFill"),
    textOutline: t("presentation.ui.shapeFormat.textOutline"),
    textEffects: t("presentation.ui.shapeFormat.textEffects"),
    text: t("presentation.ui.shapeFormat.text"),
    textDirection: t("presentation.ui.shapeFormat.textDirection"),
    textDirectionOption: (direction) =>
      t(
        `toolbar.shapeFormatOption.textDirection.${direction}` as "toolbar.shapeFormatOption.textDirection.horizontal",
      ),
    alignText: t("presentation.ui.shapeFormat.alignText"),
    alignTextOption: (align) =>
      t(
        `toolbar.shapeFormatOption.verticalAlign.${align}` as "toolbar.shapeFormatOption.verticalAlign.middle",
      ),
    createLink: t("presentation.ui.shapeFormat.createLink"),
    accessibility: t("presentation.ui.shapeFormat.accessibility"),
    altText: t("presentation.shapeAltText"),
    arrange: t("presentation.home.arrange"),
    position: t("presentation.ui.shapeFormat.position"),
    wrapText: t("presentation.ui.shapeFormat.wrapText"),
    bringForward: t("presentation.contextMenu.bringForward"),
    bringToFront: t("presentation.contextMenu.bringToFront"),
    sendBackward: t("presentation.contextMenu.sendBackward"),
    sendToBack: t("presentation.contextMenu.sendToBack"),
    selectionPane: t("toolbar.selectionPane"),
    align: t("presentation.ribbon.align"),
    alignOption: (action) =>
      t(
        `presentation.arrange.${action === "distributeHorizontal" ? "distributeHorizontally" : action === "distributeVertical" ? "distributeVertically" : `align${action[0]!.toUpperCase()}${action.slice(1)}`}` as "presentation.arrange.alignLeft",
      ),
    group: t("presentation.group.group"),
    ungroup: t("presentation.group.ungroup"),
    rotate: t("presentation.ui.shapeFormat.rotate"),
    rotateOption: (action) =>
      action === "rotateRight90"
        ? t("presentation.rotate.right")
        : action === "rotateLeft90"
          ? t("presentation.rotate.left")
          : action === "flipHorizontal"
            ? t("presentation.flip.horizontal")
            : t("presentation.flip.vertical"),
    moreRotationOptions: t("presentation.arrange.moreRotationOptions"),
    size: t("presentation.smartartContext.sizeGroup"),
    width: t("presentation.tableRibbon.widthShort"),
    height: t("presentation.tableRibbon.heightShort"),
    sizeUnit: "px",
    lockAspectRatio: t("presentation.tableRibbon.lockAspectRatio"),
    mixed: t("toolbar.fontPickerMixed"),
    formatPane: t("presentation.ui.shapeFormat.formatPane"),
    themeColors: t("spreadsheet.themeColors"),
    standardColors: t("spreadsheet.standardColors"),
    recentColors: t("spreadsheet.recentColors"),
    moreFillColors: t("spreadsheet.moreColors"),
    moreOutlineColors: t("spreadsheet.moreColors"),
    moreTextColors: t("spreadsheet.moreColors"),
    noFill: t("presentation.home.noFill"),
    noOutline: t("presentation.home.noOutline"),
  };

  // The Shape Format tab's adapter: only WordArt Styles is shown for a text box here (`groups`); the others are the
  // tab's required parts, inert while their groups are not drawn.
  const inert = { disabled: true, disabledReason: "" } as const;
  const noColor = { value: undefined, onPick: () => undefined, ...inert };
  const noEffect = {
    value: "none" as OfficeShapeEffect,
    available: [] as OfficeShapeEffect[],
    onPick: () => undefined,
    ...inert,
  };
  const fillOf = (value: string | null | undefined) =>
    value === "none" ? "none" : (value ?? undefined);
  const adapter: OfficeShapeFormatAdapter = {
    application: "presentation",
    labels,
    insert: {
      onInsert: () => undefined,
      recentStorageKey: "mrai.canvas.shapes.recent",
      ...inert,
    },
    // Change Shape: the deck's (presentationShapeConversionPatch), on the canvas's shapes (P5)
    changeShape: props.onChangeShape && kind === "shape" && editable
      ? {
          onChange: (preset) => props.onChangeShape?.(preset),
          selectedPreset: (props.lineEnds?.kind as OfficeShapePreset | undefined) ?? (elements.length === 1 && typeof elements[0]!.data.preset === "string" ? (elements[0]!.data.preset as OfficeShapePreset) : undefined),
          mixed: elements.some((each) => each.data.preset !== elements[0]!.data.preset),
          recentStorageKey: "mrai.canvas.shapes.recent",
        }
      : {
          onChange: () => undefined,
          recentStorageKey: "mrai.canvas.shapes.recent",
          ...inert,
        },
    textBox: { onInsert: () => undefined, ...inert },
    // Shape Styles, Shape Fill, Shape Outline, Shape Effects: a shape's (a style sets fill, line, effect and the words'
    // colour together; a fill picked by hand is flat -- the style's gradient goes with it)
    styles: shape
      ? {
          recipes: CANVAS_SHAPE_STYLES,
          value: sameShape("style") ? shape.style : null,
          quickCount: 3, 
          disabled: !editable,
          onCommit: (recipe) =>
            props.onPatchEach((element) => shapeStylePatch(recipe, element)),
        }
      : { recipes: [], value: null, onCommit: () => undefined, ...inert },
    fill: shape
      ? {
          value: sameShape("fill")
            ? shape.fill === "transparent"
              ? "none"
              : (shape.fill ?? undefined)
            : undefined,
          mixed: !sameShape("fill"),
          disabled: !editable,
          onPick: (color) =>
            onPatch({ fill: color ?? "transparent", style: null }),
        }
      : noColor,
    outline: shape
      ? {
          value: sameShape("stroke")
            ? shape.stroke.width === 0
              ? "none"
              : shape.stroke.color
            : undefined,
          mixed: !sameShape("stroke"),
          disabled: !editable,
          onPick: (color) =>
            props.onPatchEach((element) => ({
              stroke: color
                ? {
                    ...shapeFormat(element).stroke,
                    color,
                    width: shapeFormat(element).stroke.width || 2,
                  }
                : { ...shapeFormat(element).stroke, width: 0 },
            })),
          weightPt: sameShape("stroke")
            ? Math.round((shape.stroke.width / PX_PER_PT) * 4) / 4
            : null,
          onWeight: (pt) =>
            props.onPatchEach((element) => ({
              stroke: {
                ...shapeFormat(element).stroke,
                width: Math.round(pt * PX_PER_PT * 10) / 10,
              },
            })),
          lineStyle: sameShape("stroke")
            ? shape.stroke.dash === "dash"
              ? "dashed"
              : shape.stroke.dash === "dot"
                ? "dotted"
                : "solid"
            : null,
          onLineStyle: (style) =>
            props.onPatchEach((element) => ({
              stroke: {
                ...shapeFormat(element).stroke,
                dash:
                  style === "dashed"
                    ? "dash"
                    : style === "dotted"
                      ? "dot"
                      : "solid",
              },
            })),
          
          // changed once drawn); anything that is not a line has none
          lineEnds: props.lineEnds?.value ?? null,
          onLineEnds: (next) => props.lineEnds?.onChange(next),
          lineEndsCapability: props.lineEnds && editable ? undefined : inert,
        }
      : {
          ...noColor,
          weightPt: null,
          onWeight: () => undefined,
          lineStyle: null,
          onLineStyle: () => undefined,
          lineEnds: null,
          onLineEnds: () => undefined,
        },
    effects: shape
      ? {
          value: (sameShape("effect")
            ? shape.effect === "soft_edge"
              ? "softEdge"
              : shape.effect
            : "none") as OfficeShapeEffect,
          available: [
            "none",
            "shadow",
            "reflection",
            "glow",
            "softEdge",
            "bevel",
          ],
          disabled: !editable,
          onPick: (effect) =>
            onPatch({
              effect:
                effect === "none"
                  ? shapes.some((each) => each.style)
                    ? "none"
                    : null
                  : ((effect === "softEdge"
                      ? "soft_edge"
                      : effect) as ShapeEffect),
            }),
        }
      : noEffect,
    wordArt: {
      value: first && same("wordArt") ? first.wordArt : null,
      disabled,
      onCommit: (recipe) => onPatch(wordArtStylePatch(recipe.id)),
    },
    textFill: {
      // (plain words: their automatic colour -- the face has a colour to put back)
      value:
        first && same("textFill")
          ? fillOf(first.textFill ?? (first.wordArt ? null : "#1f2328"))
          : undefined,
      mixed: !same("textFill"),
      disabled,
      onPick: (color) => onPatch({ text_fill: color ?? "none" }),
    },
    textOutline: {
      value:
        first && same("textOutline")
          ? fillOf(first.textOutline ?? (first.wordArt ? null : "none"))
          : undefined,
      lastColor: "#1f2328",
      mixed: !same("textOutline"),
      disabled,
      onPick: (color) =>
        onPatch(
          color
            ? { text_outline: color, text_outline_width: 1 }
            : { text_outline: "none", text_outline_width: null },
        ),
    },
    textEffects: {
      value: (first && same("textEffect")
        ? first.textEffect
        : "none") as OfficeShapeEffect,
      available: ["none", ...TEXT_EFFECTS],
      disabled,
      // (no effect: over a WordArt style it is stated, taking the style's own away; on plain words it is nothing)
      onPick: (effect) =>
        onPatch({
          text_effect:
            effect === "none"
              ? formats.some((each) => each.wordArt)
                ? "none"
                : null
              : (effect as TextEffect),
        }),
    },
    altText: {
      active: props.altTextOpen,
      onOpen: props.onAltText,
      disabled: elements.length !== 1,
      disabledReason:
        elements.length !== 1
          ? t("presentation.smartartContext.noShapeSelectedReason")
          : undefined,
    },
    // Arrange (Microsoft Support, "Align or arrange objects"): one layer at a time or to the end; align two or more
    // with each other, distribute three or more; group two or more; a quarter turn or a flip; the size in px
    zOrder: { onAction: props.arrange.zOrder, disabled: !editable },
    // the canvas's Selection Pane: the board's things and the windows in their one order (BoardSelectionPane)
    selectionPane: {
      onSelect: () => props.onSelectionPane?.(),
      disabled: !props.onSelectionPane,
    },
    alignObjects: {
      onAction: props.arrange.align,
      isActionDisabled: (action) =>
        !editable || !alignApplies(action, elements.length),
      disabled: !editable,
    },
    group: {
      grouped: props.grouped,
      onGroup: props.arrange.group,
      onUngroup: props.arrange.ungroup,
      canGroup: editable && elements.length >= 2,
      canUngroup: editable && props.grouped,
      disabled: !editable,
      // Regroup: the group the selection was last ungrouped from, this session (the deck's memory, through the board)
      regroup: { label: t("office.shapeContextMenu.regroup"), onSelect: () => props.regroup?.(), disabled: !editable || !props.regroup, disabledReason: !editable || !props.regroup ? t("presentation.arrange.regroupUnavailable") : undefined },
    },
    selectionCount:
      elements.length > 1
        ? { count: elements.length, label: String(elements.length) }
        : undefined,
    rotate: { onAction: props.arrange.rotate, disabled: !editable || locked },
    size: {
      width: sameBox(2) ? String(Math.round(elements[0]!.xywh[2])) : "",
      height: sameBox(3) ? String(Math.round(elements[0]!.xywh[3])) : "",
      mixed: { width: !sameBox(2), height: !sameBox(3) },
      step: 1,
      max: 20000,
      disabled: !editable || locked,
      onCommit: (axis, value) => {
        const number = Number.parseFloat(value);
        if (Number.isFinite(number) && number > 0)
          props.arrange.size(axis, number, keepAspect);
      },
      lockAspect: {
        value: keepAspect,
        onToggle: () => onPatch({ lock_aspect: keepAspect ? null : true }),
        disabled: !editable,
      },
    },
  };

  
  // in a group wasted the width). Delete is the Delete key and the right-click menu's, as in PowerPoint.
  const arrangeExtra = (
    <OfficeHomeCommandStack rows={3}>
      <OfficeHomeCommand
        active={locked}
        disabled={!editable}
        icon={<OfficeSemanticIcon semanticId="security.lock" size={18} />}
        label={locked ? t("presentation.contextMenu.unlock") : t("presentation.contextMenu.lock")}
        displayLabel={locked ? t("presentation.contextMenu.unlock") : t("presentation.contextMenu.lock")}
        onClick={() => props.arrange.lock(!locked)}
        testId="whiteboard-ribbon-lock"
        variant="compact"
      />
      <OfficeHomeCommand
        active={props.altTextOpen}
        disabled={elements.length !== 1}
        disabledReason={elements.length !== 1 ? t("presentation.smartartContext.noShapeSelectedReason") : undefined}
        icon={<OfficeSemanticIcon semanticId="object.altText" size={18} />}
        label={t("presentation.shapeAltText")}
        displayLabel={t("presentation.shapeAltText")}
        onClick={props.onAltText}
        testId="whiteboard-ribbon-alt-text"
        variant="compact"
      />
    </OfficeHomeCommandStack>
  );
  // the Shape Format tab's own Arrange and Size groups, then Lock and Delete (every kind of selection has them)
  const arrangeParts: RibbonPart[] = [
    {
      id: "arrange",
      label: t("presentation.home.arrange"),
      icon: <OfficeSemanticIcon semanticId="object.align" size={24} />,
      node: (
        <OfficeShapeFormatTab
          adapter={adapter}
          testIdPrefix="whiteboard-ribbon"
          groups={["arrange"]}
          arrangeExtra={arrangeExtra}
          ribbon="canvas"
        />
      ),
    },
    {
      id: "size",
      label: t("presentation.smartartContext.sizeGroup"),
      icon: (
        <OfficeSemanticIcon semanticId="object.lockAspectRatio" size={24} />
      ),
      node: (
        <OfficeShapeFormatTab
          adapter={adapter}
          testIdPrefix="whiteboard-ribbon"
          groups={["size"]}
          ribbon="canvas"
        />
      ),
    },
  ];

  
  const quickOn = Boolean(props.compact) && !fullChosen && QUICK_KINDS.has(kind);
  let quickBar: (own: ReactNode) => ReactNode = () => null;
  if (quickOn) {
    const quickPlace: CSSProperties | undefined = props.anchor
      ? { left: props.anchor.left, bottom: props.anchor.bottom, ["--ribbon-offset" as string]: `${props.anchor.offset}px`, maxWidth: `${Math.min(560, Math.max(240, props.anchor.width - 32))}px` }
      : undefined;
    const layer = (
      <QuickMenu label={t("mrnoteWorkspace.whiteboard.quickLayer")} icon={<OfficeSemanticIcon semanticId="object.layers" size={18} />} disabled={!editable} testId="whiteboard-quick-layer">
        {(
          [
            ["bringToFront", "object.bringToFront", t("presentation.contextMenu.bringToFront")],
            ["bringForward", "object.bringForward", t("presentation.contextMenu.bringForward")],
            ["sendBackward", "object.sendBackward", t("presentation.contextMenu.sendBackward")],
            ["sendToBack", "object.sendToBack", t("presentation.contextMenu.sendToBack")],
          ] as const
        ).map(([action, icon, label]) => (
          <DropdownMenuItem key={action} onSelect={() => props.arrange.zOrder(action)} data-testid={`whiteboard-quick-layer-${action}`}>
            <OfficeSemanticIcon semanticId={icon} size={16} />
            <span>{label}</span>
          </DropdownMenuItem>
        ))}
      </QuickMenu>
    );
    const lock = (
      <QuickButton
        label={locked ? t("presentation.contextMenu.unlock") : t("presentation.contextMenu.lock")}
        icon={<OfficeSemanticIcon semanticId="security.lock" size={18} />}
        active={locked}
        disabled={!editable}
        onClick={() => props.arrange.lock(!locked)}
        testId="whiteboard-quick-lock"
      />
    );
    const more = (
      <QuickMenu label={t("mrnoteWorkspace.whiteboard.quickMore")} icon={<OfficeSemanticIcon semanticId="overflow.more" size={18} />} testId="whiteboard-quick-more" chevron={false}>
        {elements.length >= 2 ? (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger data-testid="whiteboard-quick-more-align">
              <OfficeSemanticIcon semanticId="object.align" size={16} />
              <span>{t("presentation.ribbon.align")}</span>
            </DropdownMenuSubTrigger>
            <RibbonDropdownMenuSubContent className="note-editor-toolbar-menu">
              {(["left", "center", "right", "top", "middle", "bottom", "distributeHorizontal", "distributeVertical"] as const).map((action) => (
                <DropdownMenuItem key={action} disabled={!editable || !alignApplies(action, elements.length)} onSelect={() => props.arrange.align(action)} data-testid={`whiteboard-quick-align-${action}`}>
                  {labels.alignOption(action)}
                </DropdownMenuItem>
              ))}
            </RibbonDropdownMenuSubContent>
          </DropdownMenuSub>
        ) : null}
        <DropdownMenuSub>
          <DropdownMenuSubTrigger data-testid="whiteboard-quick-more-rotate">
            <OfficeSemanticIcon semanticId="object.rotate" size={16} />
            <span>{labels.rotate}</span>
          </DropdownMenuSubTrigger>
          <RibbonDropdownMenuSubContent className="note-editor-toolbar-menu">
            {(["rotateRight90", "rotateLeft90", "flipHorizontal", "flipVertical"] as const).map((action) => (
              <DropdownMenuItem key={action} disabled={!editable || locked} onSelect={() => props.arrange.rotate(action)} data-testid={`whiteboard-quick-rotate-${action}`}>
                {labels.rotateOption(action)}
              </DropdownMenuItem>
            ))}
          </RibbonDropdownMenuSubContent>
        </DropdownMenuSub>
        {elements.length >= 2 ? (
          <DropdownMenuItem disabled={!editable} onSelect={props.arrange.group} data-testid="whiteboard-quick-group">
            <OfficeSemanticIcon semanticId="object.group" size={16} />
            <span>{t("presentation.group.group")}</span>
          </DropdownMenuItem>
        ) : null}
        {props.grouped ? (
          <DropdownMenuItem disabled={!editable} onSelect={props.arrange.ungroup} data-testid="whiteboard-quick-ungroup">
            <OfficeSemanticIcon semanticId="object.ungroup" size={16} />
            <span>{t("presentation.group.ungroup")}</span>
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem disabled={elements.length !== 1} onSelect={props.onAltText} data-testid="whiteboard-quick-alt-text">
          <OfficeSemanticIcon semanticId="object.altText" size={16} />
          <span>{t("presentation.shapeAltText")}</span>
        </DropdownMenuItem>
        {props.onSelectionPane ? (
          <DropdownMenuItem onSelect={() => props.onSelectionPane?.()} data-testid="whiteboard-quick-selection-pane">
            <OfficeSemanticIcon semanticId="object.selectionPane" size={16} />
            <span>{t("toolbar.selectionPane")}</span>
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem disabled={!editable} onSelect={props.onDelete} data-testid="whiteboard-quick-delete">
          <OfficeSemanticIcon semanticId="edit.delete" size={16} />
          <span>{t("mrnoteWorkspace.whiteboard.delete")}</span>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => chooseFull(true)} data-testid="whiteboard-quick-all-options">
          <OfficeSemanticIcon semanticId="layout.panel.top" size={16} />
          <span>{t("mrnoteWorkspace.whiteboard.quickAllOptions")}</span>
        </DropdownMenuItem>
      </QuickMenu>
    );
    const tail = (
      <>
        <QuickSeparator />
        {layer}
        {lock}
        <QuickSeparator />
        {more}
      </>
    );
    quickBar = (own: ReactNode) => (
      <QuickBar kind={kind} label={t("mrnoteWorkspace.whiteboard.formatRibbon")} style={quickPlace} motionState={props.motionState}>
        {own}
        {tail}
      </QuickBar>
    );
  }
  if (quickOn && kind !== "smartart") {
    const palette = (value: string | null | undefined, onPick: (color: string | null) => void, testIdPrefix: string, noFill?: string) => (
      <CanvasRibbonPalette
        value={value && value !== "none" ? value : undefined}
        labels={{ ...paletteLabels, noFill: noFill ?? paletteLabels.noFill }}
        onPick={onPick}
        testIdPrefix={testIdPrefix}
      />
    );
    let own: ReactNode = null;
    if (kind === "shape") {
      const fillValue = shape && sameShape("fill") ? (shape.fill === "transparent" ? "none" : (shape.fill ?? null)) : null;
      const strokeValue = shape && sameShape("stroke") ? (shape.stroke.width === 0 ? "none" : shape.stroke.color) : null;
      const weightPt = shape && sameShape("stroke") ? Math.round((shape.stroke.width / PX_PER_PT) * 4) / 4 : null;
      const dash = shape && sameShape("stroke") ? (shape.stroke.dash === "dash" ? "dashed" : shape.stroke.dash === "dot" ? "dotted" : "solid") : null;
      own = (
        <>
          {props.onChangeShape ? (
            <QuickMenu label={t("presentation.changeShape")} icon={<OfficeSemanticIcon semanticId="shape.change" size={18} />} disabled={!editable} testId="whiteboard-quick-change-shape" wide>
              <OfficeShapeCatalogPanel
                application="document"
                disabled={!editable}
                onSelect={(preset) => props.onChangeShape?.(preset)}
                recentStorageKey="mrai.canvas.shapes.recent"
                selectedPreset={(props.lineEnds?.kind as OfficeShapePreset | undefined) ?? (elements.length === 1 && typeof elements[0]!.data.preset === "string" ? (elements[0]!.data.preset as OfficeShapePreset) : undefined)}
                testIdPrefix="whiteboard-quick-change-shape"
              />
            </QuickMenu>
          ) : null}
          <QuickMenu label={t("presentation.shapeFormatFill")} icon={<QuickSwatch color={fillValue} />} disabled={!editable || !shape} testId="whiteboard-quick-fill">
            {palette(fillValue, (color) => adapter.fill.onPick(color ?? null), "whiteboard-quick-fill-palette")}
          </QuickMenu>
          <QuickMenu label={t("presentation.shapeFormatOutline")} icon={<QuickSwatch color={strokeValue} as="ring" />} disabled={!editable || !shape} testId="whiteboard-quick-outline">
            {palette(strokeValue, (color) => adapter.outline.onPick(color ?? null), "whiteboard-quick-outline-palette", t("presentation.home.noOutline"))}
            <QuickChoices<number>
              label={t("presentation.home.lineWeight")}
              value={weightPt}
              choices={QUICK_WEIGHTS_PT.map((pt) => ({ value: pt, label: `${pt} pt`, icon: <span className={styles.quickWeight} style={{ height: Math.max(1, Math.round(pt * PX_PER_PT)) }} /> }))}
              onPick={(pt) => adapter.outline.onWeight(pt)}
              disabled={!editable}
              testId="whiteboard-quick-outline-weight"
            />
            <QuickChoices<"solid" | "dashed" | "dotted">
              label={t("presentation.home.dashes")}
              value={dash}
              choices={(["solid", "dashed", "dotted"] as const).map((style) => ({ value: style, label: t(`presentation.shapeOutlineStyle.${style}` as "presentation.shapeOutlineStyle.solid"), icon: <span className={styles.quickDash} data-dash={style} /> }))}
              onPick={(style) => adapter.outline.onLineStyle(style)}
              disabled={!editable}
              testId="whiteboard-quick-outline-dash"
            />
            {props.lineEnds ? (
              
              <div className={styles.quickChoices} role="group" aria-label={t("officeArrows.arrows")} data-testid="whiteboard-quick-outline-arrows">
                <span className={styles.quickChoicesLabel}>{t("officeArrows.arrows")}</span>
                <OfficeLineEndsPicker value={props.lineEnds.value} disabled={!editable} onChange={(next) => props.lineEnds?.onChange(next)} testIdPrefix="whiteboard-quick-outline-arrows" />
              </div>
            ) : null}
          </QuickMenu>
          <QuickButton label={t("presentation.smartartContext.menu.editText")} icon={<OfficeSemanticIcon semanticId="text.type" size={18} />} disabled={!editable || elements.length !== 1} onClick={props.onEditText} testId="whiteboard-quick-edit-text" />
        </>
      );
    } else if (kind === "sticky") {
      const fills = elements.map((element) => (typeof element.data.fill === "string" ? element.data.fill : null));
      const fill = fills.every((each) => each === fills[0]) ? fills[0] : null;
      
      // bar had colour, layer and lock only)
      const sizes = elements.map((element) => (typeof element.data.font_size === "number" ? element.data.font_size : null));
      const sizeNow = sizes.every((each) => each === sizes[0]) ? sizes[0] : undefined;
      const stickyPt = typeof sizeNow === "number" ? Math.round((sizeNow / PX_PER_PT) * 10) / 10 : null;
      const stickyBold = elements.length > 0 && elements.every((element) => element.data.bold === true);
      own = (
        <>
          <QuickMenu label={t("mrnoteWorkspace.canvasDock.stickyColor")} icon={<QuickSwatch color={fill ?? "#ffe58a"} />} disabled={!editable} testId="whiteboard-quick-sticky-color">
            <CanvasColorPalette value={fill} onPick={(color) => color && onPatch({ fill: color })} testIdPrefix="whiteboard-quick-sticky-color-palette" featured={{ label: t("mrnoteWorkspace.canvasDock.stickyColor"), colors: STICKY_COLORS }} />
          </QuickMenu>
          <QuickMenu
            label={t("toolbar.fontSize")}
            icon={<span className={styles.quickSize}>{sizeNow === null ? t("presentation.runFontSizeAuto") : (stickyPt ?? "–")}</span>}
            disabled={!editable}
            testId="whiteboard-quick-sticky-size"
          >
            <DropdownMenuItem onSelect={() => onPatch({ font_size: null })} data-testid="whiteboard-quick-sticky-size-auto">
              {t("presentation.runFontSizeAuto")}
            </DropdownMenuItem>
            {QUICK_FONT_SIZES.map((pt) => (
              <DropdownMenuItem key={pt} onSelect={() => onPatch({ font_size: Math.round(pt * PX_PER_PT * 10) / 10 })} data-testid={`whiteboard-quick-sticky-size-${pt}`}>
                {pt}
              </DropdownMenuItem>
            ))}
          </QuickMenu>
          <QuickButton
            label={t("toolbar.bold")}
            icon={<OfficeSemanticIcon semanticId="text.bold" size={18} />}
            active={stickyBold}
            disabled={!editable}
            onClick={() => onPatch({ bold: stickyBold ? null : true })}
            testId="whiteboard-quick-sticky-bold"
          />
        </>
      );
    } else if (kind === "text") {
      const textColor = first && same("textFill") && first.textFill && first.textFill !== "none" ? first.textFill : "#1f2328";
      const alignNow = first && same("align") ? first.align : null;
      const toggleOf = (key: "bold" | "italic" | "underline", label: string, icon: "text.bold" | "text.italic" | "text.underline") => (
        <QuickButton
          key={key}
          label={label}
          icon={<OfficeSemanticIcon semanticId={icon} size={18} />}
          active={formats.length > 0 && formats.every((each) => each[key])}
          disabled={disabled}
          onClick={() => onPatch({ [key]: formats.every((each) => each[key]) ? null : true })}
          testId={`whiteboard-quick-${key}`}
        />
      );
      own = (
        <>
          <QuickMenu label={t("toolbar.fontSize")} icon={<span className={styles.quickSize}>{sizePt ?? "–"}</span>} disabled={disabled} testId="whiteboard-quick-font-size">
            {QUICK_FONT_SIZES.map((pt) => (
              <DropdownMenuItem key={pt} onSelect={() => onPatch({ font_size: Math.round(pt * PX_PER_PT * 10) / 10 })} data-testid={`whiteboard-quick-font-size-${pt}`}>
                <span className={styles.quickMenuCheck} aria-hidden="true">{sizePt === pt ? "✓" : ""}</span>
                <span>{pt}</span>
              </DropdownMenuItem>
            ))}
          </QuickMenu>
          {toggleOf("bold", t("toolbar.bold"), "text.bold")}
          {toggleOf("italic", t("toolbar.italic"), "text.italic")}
          {toggleOf("underline", t("toolbar.underline"), "text.underline")}
          <QuickMenu label={t("toolbar.textColor")} icon={<QuickSwatch color={textColor} as="under" />} disabled={disabled} testId="whiteboard-quick-font-color" open={fontColorOpen} onOpenChange={setFontColorOpen}>
            {palette(textColor, (color) => {
              onPatch({ text_fill: color ?? "none" });
              setFontColorOpen(false);
            }, "whiteboard-quick-font-color-palette")}
          </QuickMenu>
          <QuickMenu label={t("toolbar.paragraph")} icon={<DocsHomeIcon name={alignNow === "center" ? "alignCenter" : alignNow === "right" ? "alignRight" : "alignLeft"} size={18} />} disabled={disabled} testId="whiteboard-quick-align">
            {(
              [
                ["left", "alignLeft", t("toolbar.alignLeft")],
                ["center", "alignCenter", t("toolbar.alignCenter")],
                ["right", "alignRight", t("toolbar.alignRight")],
              ] as const
            ).map(([value, icon, label]) => (
              <DropdownMenuItem key={value} onSelect={() => onPatch({ align: value })} data-testid={`whiteboard-quick-align-${value}`}>
                <DocsHomeIcon name={icon} size={16} />
                <span>{label}</span>
                <span className={styles.quickMenuCheck} aria-hidden="true">{alignNow === value ? "✓" : ""}</span>
              </DropdownMenuItem>
            ))}
          </QuickMenu>
        </>
      );
    } else if (kind === "image") {
      const only = elements.length === 1 ? elements[0]! : null;
      own = (
        <>
          {props.onCropMode ? (
            <QuickButton
              label={t("presentation.cameo.crop")}
              icon={<OfficeSemanticIcon semanticId="image.crop" size={18} />}
              active={Boolean(props.cropping)}
              disabled={!editable || !only || only.data.lock === true}
              onClick={() => props.onCropMode?.()}
              testId="whiteboard-quick-crop"
            />
          ) : null}
          <QuickButton label={t("presentation.shapeAltText")} icon={<OfficeSemanticIcon semanticId="object.altText" size={18} />} active={props.altTextOpen} disabled={!only} onClick={props.onAltText} testId="whiteboard-quick-picture-alt-text" />
        </>
      );
    }
    return quickBar(own);
  }
  /** Back to the compact bar from the full ribbon (the person chose All options). */
  const backToCompact: ReactNode = props.compact && QUICK_KINDS.has(kind) ? (
    <button
      type="button"
      className={styles.ribbonCompact}
      aria-label={t("mrnoteWorkspace.whiteboard.quickFewer")}
      title={t("mrnoteWorkspace.whiteboard.quickFewer")}
      onClick={() => chooseFull(false)}
      data-testid="whiteboard-ribbon-compact"
    >
      <OfficeSemanticIcon semanticId="nav.chevrons.collapse" size={14} />
    </button>
  ) : null;

  /** SmartArt Format's Shape Styles on one shape of the selected SmartArt: its own fill and line, over the style's. */
  const nodeAdapter = (item: number): OfficeShapeFormatAdapter => {
    const art = elements[0]!;
    const own = smartArtItemPaints(art.data.nodes)[item];
    const paintNode = (paint: {
      fill?: string | null;
      stroke?: string | null;
    }) => {
      const next = smartArtNodePainted(art.data.nodes, item, paint);
      if (next) props.onSmartArtNodes?.(next, item);
    };
    return {
      ...adapter,
      styles: {
        recipes: CANVAS_SHAPE_STYLES,
        value: null,
        quickCount: 3, 
        disabled: !editable,
        onCommit: (recipe) =>
          paintNode({ fill: recipe.fill, stroke: recipe.stroke }),
      },
      fill: {
        value: own?.fill,
        disabled: !editable,
        onPick: (color) => paintNode({ fill: color ?? null }),
      },
      outline: {
        ...adapter.outline,
        value: own?.stroke,
        disabled: !editable,
        onPick: (color) => paintNode({ stroke: color ?? null }),
        weight: inert,
        lineStyleCapability: inert,
        lineEndsCapability: inert,
      },
      effects: noEffect,
    };
  };

  // a picture's part: Picture Format's Picture Styles, Picture Border, Picture Effects, Crop (aspect ratio, reset)
  // and Alt Text, then Arrange and Size -- PowerPoint's Picture Format tab for a selected picture
  // an icon's part: PowerPoint's Graphics Format -- Graphics Styles (the deck's gallery), Graphics Fill and Outline
  // (the whole graphic: "whatever color you choose is going to apply to the entire image"), Graphics Effects, then
  // Arrange and Size (CANVAS-PPT-PORT P3, the deck's own graphic fields and helpers)
  if (kind === "graphic") {
    const block = (elements[0]!.data.block ?? {}) as PresentationImageBlock;
    const graphic = (edit: (target: PresentationImageBlock) => PresentationImageBlock | null) => props.onGraphic?.(edit);
    const fill = officeGraphicPaint(block, "graphicFill");
    const outline = officeGraphicPaint(block, "graphicOutline");
    // a graphic with no outline takes Text 1 when given a weight or dash, as PowerPoint adds it (the deck's rule)
    const defaultOutline = { color: CANVAS_THEME_GRID.tx1 };
    const effect = pictureView(elements[0]!).data.effect as string | undefined;
    const palette = (field: "graphicFill" | "graphicOutline") => ({
      value: (field === "graphicFill" ? fill : outline) && (field === "graphicFill" ? fill : outline) !== "none" ? (field === "graphicFill" ? fill : outline) : undefined,
      recents: canvasRecents,
      allowNoFill: true,
      noFillSelected: (field === "graphicFill" ? fill : outline) === "none",
      labels: { ...paletteLabels, noFill: field === "graphicFill" ? t("presentation.home.noFill") : t("presentation.home.noOutline") },
      onPick: (next: string | null) => {
        if (next) rememberCanvasColor(next);
        graphic((target) => withOfficeGraphicPaint(target, field, next));
      },
      testIdPrefix: `whiteboard-ribbon-graphic-${field === "graphicFill" ? "fill" : "outline"}-palette`,
    });
    return (
      <div
        className={`${styles.ribbon} office-ribbon-skin`}
        data-whiteboard-toolbar=""
        role="toolbar"
        aria-label={t("mrnoteWorkspace.whiteboard.formatRibbon")}
        data-testid="whiteboard-ribbon"
        data-ribbon-kind="graphic"
        data-state={props.motionState ?? "open"}
        style={ribbonPlace}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <RibbonParts
          parts={[
            {
              id: "graphic-styles",
              label: t("presentation.officeGraphic.stylesGroup"),
              icon: <OfficeSemanticIcon semanticId="shape.fill" size={24} />,
              node: (
                <OfficeHomeRibbonGroup label={t("presentation.officeGraphic.stylesGroup")} testId="whiteboard-ribbon-graphic-styles-group">
                  <OfficeHomeCommandRow>
                    <PresentationGraphicStyleGallery
                      block={block}
                      themeColors={CANVAS_THEME_GRID}
                      disabled={!editable}
                      onCommit={(style) => graphic((target) => withOfficeGraphicStyle(target, style))}
                    />
                    <OfficeHomeCommandStack rows={3}>
                      <DropdownMenu modal={false}>
                        <DropdownMenuTrigger asChild>
                          <OfficeHomeMenuTrigger
                            disabled={!editable}
                            hasMenuIndicator
                            icon={
                              <span className="note-editor-office-toolbar__color-glyph">
                                <OfficeSemanticIcon semanticId="shape.fill" size={16} />
                                <span className="note-editor-office-toolbar__color-underline" style={{ background: fill && fill !== "none" ? fill : "transparent" }} />
                              </span>
                            }
                            label={t("presentation.officeGraphic.fill")}
                            testId="whiteboard-ribbon-graphic-fill"
                            variant="compact"
                          />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start" className="note-editor-toolbar-menu" data-testid="whiteboard-ribbon-graphic-fill-menu">
                          <OfficeColorPalettePanel {...palette("graphicFill")} />
                        </DropdownMenuContent>
                      </DropdownMenu>
                      <DropdownMenu modal={false}>
                        <DropdownMenuTrigger asChild>
                          <OfficeHomeMenuTrigger
                            disabled={!editable}
                            hasMenuIndicator
                            icon={
                              <span className="note-editor-office-toolbar__color-glyph">
                                <OfficeSemanticIcon semanticId="shape.outline" size={16} />
                                <span className="note-editor-office-toolbar__color-underline" style={{ background: outline && outline !== "none" ? outline : "transparent" }} />
                              </span>
                            }
                            label={t("presentation.officeGraphic.outline")}
                            testId="whiteboard-ribbon-graphic-outline"
                            variant="compact"
                          />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start" className="note-editor-toolbar-menu" data-testid="whiteboard-ribbon-graphic-outline-menu">
                          <OfficeOutlineMenuContent
                            palette={palette("graphicOutline")}
                            weight={{
                              label: t("presentation.home.lineWeight"),
                              testId: "whiteboard-ribbon-graphic-outline-width",
                              valuePt: officeGraphicOutlineWeightPt(block),
                              onPick: (points) => graphic((target) => withOfficeGraphicOutlineWeight(target, points, defaultOutline)),
                            }}
                            dashes={{
                              label: t("presentation.home.dashes"),
                              testId: "whiteboard-ribbon-graphic-outline-style",
                              value: officeGraphicOutlineDash(block),
                              options: OFFICE_GRAPHIC_OUTLINE_DASHES,
                              optionLabel: (style: OfficeGraphicOutlineDash) => t(`presentation.officeGraphic.dash.${style}` as "presentation.officeGraphic.dash.solid"),
                              optionIcon: (style: OfficeGraphicOutlineDash) => <OfficePictureMenuIcon icon={{ kind: "line-dash", dash: style }} />,
                              onPick: (style: OfficeGraphicOutlineDash) => graphic((target) => withOfficeGraphicOutlineDash(target, style, defaultOutline)),
                            }}
                          />
                        </DropdownMenuContent>
                      </DropdownMenu>
                      <DropdownMenu modal={false}>
                        <DropdownMenuTrigger asChild>
                          <OfficeHomeMenuTrigger
                            disabled={!editable}
                            hasMenuIndicator
                            icon={<OfficeSemanticIcon semanticId="shape.effects" size={16} />}
                            label={t("presentation.officeGraphic.effects")}
                            testId="whiteboard-ribbon-graphic-effects"
                            variant="compact"
                          />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start" className="note-editor-toolbar-menu">
                          {(["none", "shadow", "reflection", "glow", "softEdge", "bevel"] as const).map((each) => {
                            const stored = each === "softEdge" ? "soft_edge" : each;
                            return (
                              <DropdownMenuItem
                                key={each}
                                onSelect={() => onPatch({ effect: each === "none" ? null : stored })}
                                data-testid={`whiteboard-ribbon-graphic-effect-${each}`}
                                data-checked={(effect ?? "none") === stored || undefined}
                              >
                                {t(`toolbar.shapeFormatOption.effect.${each}` as "toolbar.shapeFormatOption.effect.none")}
                              </DropdownMenuItem>
                            );
                          })}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </OfficeHomeCommandStack>
                  </OfficeHomeCommandRow>
                </OfficeHomeRibbonGroup>
              ),
            },
            {
              id: "graphic-change",
              label: t("presentation.desktopMenu.convertToShape"),
              icon: <OfficeSemanticIcon semanticId="shape.change" size={24} />,
              node: (
                <OfficeHomeRibbonGroup label={t("presentation.officeGraphic.changeGroup")} testId="whiteboard-ribbon-graphic-change-group">
                  <OfficeHomeCommand
                    disabled={!editable || elements.length !== 1 || !props.onGraphicConvert}
                    disabledReason={elements.length !== 1 ? t("presentation.smartartContext.noShapeSelectedReason") : undefined}
                    icon={<OfficeSemanticIcon semanticId="shape.change" size={24} />}
                    label={t("presentation.desktopMenu.convertToShape")}
                    displayLabel={t("presentation.desktopMenu.convertToShape")}
                    onClick={() => props.onGraphicConvert?.()}
                    testId="whiteboard-ribbon-graphic-convert-to-shape"
                    variant="large"
                  />
                </OfficeHomeRibbonGroup>
              ),
            },
            ...arrangeParts,
          ]}
        />
      </div>
    );
  }

  if (kind === "image") {
    const pictures = elements.map(pictureFormat);
    const picture = pictures[0]!;
    const all = <T,>(read: (each: PictureFormat) => T) =>
      pictures.every(
        (each) => JSON.stringify(read(each)) === JSON.stringify(read(picture)),
      )
        ? read(picture)
        : undefined;
    const style = all((each) => each.style);
    const border = all((each) => each.border);
    const effect = all((each) => each.effect);
    return (
      <div
        className={`${styles.ribbon} office-ribbon-skin`}
        data-whiteboard-toolbar=""
        role="toolbar"
        aria-label={t("mrnoteWorkspace.whiteboard.formatRibbon")}
        data-testid="whiteboard-ribbon"
        data-ribbon-kind="image"
        data-state={props.motionState ?? "open"}
        style={ribbonPlace}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <RibbonParts
          parts={[
            {
              id: "picture-styles",
              label: t("toolbar.pictureStyles"),
              icon: <OfficeSemanticIcon semanticId="image.reset" size={24} />,
              node: (
                <OfficeHomeRibbonGroup
                  label={t("toolbar.pictureStyles")}
                  testId="whiteboard-ribbon-picture-styles-group"
                >
                  <OfficePictureStyleGallery
                    application="presentation"
                    value={(style ?? null) as OfficePictureStyleId | null}
                    labels={{
                      ariaLabel: t("toolbar.pictureStyles"),
                      more: t("toolbar.morePictureStyles"),
                    }}
                    disabled={!editable}
                    onPreviewChange={() => undefined}
                    onCommit={(id) => onPatch({ picture_style: id })}
                    visibleItemCount={5}
                    testIdPrefix="whiteboard-ribbon-picture-style"
                  />
                </OfficeHomeRibbonGroup>
              ),
            },
            {
              id: "picture-format",
              label: t("presentation.pictureRibbon.pictureBorder"),
              icon: <OfficeSemanticIcon semanticId="shape.outline" size={24} />,
              node: (
                <OfficeHomeRibbonGroup
                  label={t("presentation.pictureRibbon.pictureBorder")}
                  testId="whiteboard-ribbon-picture-format-group"
                >
                  <OfficeHomeCommandStack>
                    <DropdownMenu
                      modal={false}
                      open={fontColorOpen}
                      onOpenChange={setFontColorOpen}
                    >
                      <DropdownMenuTrigger asChild>
                        <OfficeHomeMenuTrigger
                          disabled={!editable}
                          hasMenuIndicator
                          icon={
                            <OfficeSemanticIcon
                              semanticId="shape.outline"
                              size={16}
                            />
                          }
                          label={t("presentation.pictureRibbon.pictureBorder")}
                          testId="whiteboard-ribbon-picture-border"
                          variant="compact"
                        />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent
                        align="start"
                        className="note-editor-toolbar-menu"
                      >
                        <CanvasRibbonPalette
                          value={
                            border?.color && border.color !== "none"
                              ? border.color
                              : undefined
                          }
                          labels={{
                            ...paletteLabels,
                            noFill: t("toolbar.noOutline"),
                          }}
                          allowNoFill
                          noFillSelected={border?.color === "none"}
                          onPick={(color) => {
                            onPatch({
                              border: color
                                ? {
                                    color,
                                    width:
                                      border?.width && border.width > 0
                                        ? border.width
                                        : 1,
                                    dash: border?.dash ?? "solid",
                                  }
                                : { color: "none" },
                            });
                            setFontColorOpen(false);
                          }}
                          testIdPrefix="whiteboard-ribbon-picture-border-palette"
                        />
                        <DropdownMenuSeparator />
                        {[0.75, 1.5, 3, 6].map((pt) => (
                          <DropdownMenuItem
                            key={pt}
                            onSelect={() =>
                              onPatch({
                                border: {
                                  color:
                                    border?.color && border.color !== "none"
                                      ? border.color
                                      : "#000000",
                                  width: pt,
                                  dash: border?.dash ?? "solid",
                                },
                              })
                            }
                            data-testid={`whiteboard-ribbon-picture-border-weight-${pt}`}
                            data-checked={border?.width === pt || undefined}
                          >
                            {t("presentation.home.lineWeight")} {pt} pt
                          </DropdownMenuItem>
                        ))}
                        <DropdownMenuSeparator />
                        {(["solid", "dashed", "dotted"] as const).map(
                          (dash) => (
                            <DropdownMenuItem
                              key={dash}
                              onSelect={() =>
                                onPatch({
                                  border: {
                                    color:
                                      border?.color && border.color !== "none"
                                        ? border.color
                                        : "#000000",
                                    width:
                                      border?.width && border.width > 0
                                        ? border.width
                                        : 1,
                                    dash,
                                  },
                                })
                              }
                              data-testid={`whiteboard-ribbon-picture-border-dash-${dash}`}
                              data-checked={border?.dash === dash || undefined}
                            >
                              {t(
                                `presentation.shapeOutlineStyle.${dash}` as "presentation.shapeOutlineStyle.solid",
                              )}
                            </DropdownMenuItem>
                          ),
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                    <DropdownMenu modal={false}>
                      <DropdownMenuTrigger asChild>
                        <OfficeHomeMenuTrigger
                          disabled={!editable}
                          hasMenuIndicator
                          icon={
                            <OfficeSemanticIcon
                              semanticId="shape.effects"
                              size={16}
                            />
                          }
                          label={t("toolbar.pictureEffects")}
                          testId="whiteboard-ribbon-picture-effects"
                          variant="compact"
                        />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent
                        align="start"
                        className="note-editor-toolbar-menu"
                      >
                        {(
                          [
                            "none",
                            "shadow",
                            "reflection",
                            "glow",
                            "softEdge",
                            "bevel",
                          ] as const
                        ).map((each) => {
                          const stored =
                            each === "softEdge" ? "soft_edge" : each;
                          return (
                            <DropdownMenuItem
                              key={each}
                              onSelect={() =>
                                onPatch({
                                  effect: each === "none" ? null : stored,
                                })
                              }
                              data-testid={`whiteboard-ribbon-picture-effect-${each}`}
                              data-checked={
                                (effect ?? "none") === stored || undefined
                              }
                            >
                              {t(
                                `toolbar.shapeFormatOption.effect.${each}` as "toolbar.shapeFormatOption.effect.none",
                              )}
                            </DropdownMenuItem>
                          );
                        })}
                      </DropdownMenuContent>
                    </DropdownMenu>
                    <OfficeHomeCommand
                      disabled={!editable}
                      icon={
                        <OfficeSemanticIcon
                          semanticId="image.reset"
                          size={16}
                        />
                      }
                      label={t("toolbar.resetPicture")}
                      onClick={() =>
                        props.onPatchEach((element) => ({
                          picture_style: null,
                          border: null,
                          effect: null,
                        }))
                      }
                      testId="whiteboard-ribbon-picture-reset"
                      variant="compact"
                    />
                  </OfficeHomeCommandStack>
                </OfficeHomeRibbonGroup>
              ),
            },
            {
              id: "picture-crop",
              label: t("presentation.cameo.crop"),
              icon: <OfficeSemanticIcon semanticId="image.crop" size={24} />,
              node: (
                <OfficeHomeRibbonGroup
                  label={t("presentation.cameo.crop")}
                  testId="whiteboard-ribbon-picture-crop-group"
                >
                  {/* Crop: the picture's own crop handles (Enter, Esc or a press elsewhere ends it) */}
                  <OfficeHomeCommand
                    active={Boolean(props.cropping)}
                    disabled={!editable || elements.length !== 1}
                    icon={<OfficeSemanticIcon semanticId="image.crop" size={24} />}
                    label={t("presentation.cameo.crop")}
                    onClick={() => props.onCropMode?.()}
                    testId="whiteboard-ribbon-picture-crop"
                    variant="large"
                  />
                  {/* Crop's menu (PowerPoint's Crop split button): Aspect Ratio and Reset Crop. Aspect Ratio is a
                      submenu (Radix's MenuSub), so it stands inside a menu, never bare in the group */}
                  <DropdownMenu modal={false}>
                    <DropdownMenuTrigger asChild>
                      <OfficeHomeMenuTrigger
                        disabled={!editable}
                        hasMenuIndicator
                        icon={<OfficeSemanticIcon semanticId="image.crop" size={16} />}
                        label={t("presentation.crop.aspectRatioLabel")}
                        testId="whiteboard-ribbon-picture-crop-menu"
                        variant="compact"
                      />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="note-editor-toolbar-menu">
                      <OfficePictureCropAspectRatioMenu
                        disabled={!editable}
                        icon={<OfficeSemanticIcon semanticId="image.crop" size={16} />}
                        labels={{
                          aspectRatio: t("presentation.crop.aspectRatioLabel"),
                          square: t("presentation.crop.aspectRatio.square"),
                          portrait: t("presentation.crop.aspectRatio.portrait"),
                          landscape: t("presentation.crop.aspectRatio.landscape"),
                        }}
                        onSelect={(ratioId) => {
                          const preset = PICTURE_CROP_ASPECT_RATIOS.find(
                            (each) => each.id === ratioId,
                          );
                          if (preset)
                            props.onCropToRatio?.(preset.width / preset.height);
                        }}
                        testIdPrefix="whiteboard-ribbon-picture-crop-ratio"
                      />
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        disabled={!editable || pictures.every((each) => !each.crop)}
                        onSelect={() => props.onCropToRatio?.(null)}
                        data-testid="whiteboard-ribbon-picture-crop-reset"
                      >
                        <OfficeSemanticIcon semanticId="image.crop" size={16} />
                        {t("presentation.crop.reset")}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </OfficeHomeRibbonGroup>
              ),
            },
            ...arrangeParts,
          ]}
        />
        {backToCompact}
      </div>
    );
  }

  // ink's part: Pens (colour, thickness) and Convert, as PowerPoint's Draw tab has them for selected ink
  
  if (kind === "sticky") {
    const fills = elements.map((element) => (typeof element.data.fill === "string" ? element.data.fill : null));
    const fill = fills.every((each) => each === fills[0]) ? fills[0] : null;
    
    const noteSizes = elements.map((element) => (typeof element.data.font_size === "number" ? element.data.font_size : null));
    const noteSize = noteSizes.every((each) => each === noteSizes[0]) ? noteSizes[0] : undefined;
    const noteBold = elements.length > 0 && elements.every((element) => element.data.bold === true);
    return (
      <div
        className={`${styles.ribbon} office-ribbon-skin`}
        data-whiteboard-toolbar=""
        role="toolbar"
        aria-label={t("mrnoteWorkspace.whiteboard.formatRibbon")}
        data-testid="whiteboard-ribbon"
        data-ribbon-kind="sticky"
        data-state={props.motionState ?? "open"}
        style={ribbonPlace}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <RibbonParts
          parts={[
            {
              id: "sticky-color",
              label: t("mrnoteWorkspace.canvasDock.stickyColor"),
              icon: <span className={styles.ribbonInkColor} style={{ ["--ribbon-font-color" as string]: fill ?? "#ffe58a" }} />,
              node: (
                <OfficeHomeRibbonGroup label={t("mrnoteWorkspace.canvasDock.stickyColor")} testId="whiteboard-ribbon-sticky-group">
                  <DropdownMenu modal={false}>
                    <DropdownMenuTrigger asChild>
                      <OfficeHomeMenuTrigger
                        disabled={!editable}
                        hasMenuIndicator
                        icon={<span className={styles.ribbonInkColor} style={{ ["--ribbon-font-color" as string]: fill ?? "#ffe58a" }} />}
                        label={t("mrnoteWorkspace.canvasDock.stickyColor")}
                        testId="whiteboard-ribbon-sticky-color"
                        variant="large"
                      />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="note-editor-toolbar-menu">
                      <CanvasColorPalette
                        value={fill}
                        onPick={(color) => {
                          if (color) onPatch({ fill: color });
                        }}
                        testIdPrefix="whiteboard-ribbon-sticky-color-palette"
                        featured={{ label: t("mrnoteWorkspace.canvasDock.stickyColor"), colors: STICKY_COLORS }}
                      />
                    </DropdownMenuContent>
                  </DropdownMenu>
                </OfficeHomeRibbonGroup>
              ),
            },
            {
              id: "sticky-font",
              label: t("toolbar.fontSize"),
              icon: <DocsHomeIcon name="bold" size={24} />,
              node: (
                <OfficeHomeRibbonGroup label={t("toolbar.fontSize")} testId="whiteboard-ribbon-sticky-font-group">
                  <OfficeHomeCommandStack>
                    <OfficeHomeCommandRow>
                      <RibbonValueCombobox
                        testId="whiteboard-ribbon-sticky-size"
                        label={t("presentation.runFontSize")}
                        placeholder={noteSize === null ? t("presentation.runFontSizeAuto") : t("toolbar.fontSize")}
                        inputMode="decimal"
                        className="note-editor-ribbon-value-combobox--font-size"
                        selectOnFocus
                        {...sizeBox("sticky", typeof noteSize === "number" ? String(Math.round((noteSize / PX_PER_PT) * 10) / 10) : "")}
                        mixed={noteSize === undefined}
                        disabled={!editable}
                        options={FONT_SIZES}
                        onRememberSelection={() => undefined}
                        onCommit={(value) => {
                          setSizeDraft(null);
                          // (emptied: Auto again, the words fitted to the note)
                          if (!value.trim()) {
                            onPatch({ font_size: null });
                            return true;
                          }
                          const pt = parseOfficeFontSizeInput(value, "powerpoint");
                          if (pt === undefined || pt < 3 || pt > 300) return false;
                          onPatch({ font_size: Math.round(pt * PX_PER_PT * 10) / 10 });
                          return true;
                        }}
                      />
                    </OfficeHomeCommandRow>
                    <OfficeHomeCommandRow>
                      <OfficeHomeCommand
                        active={noteBold}
                        disabled={!editable}
                        icon={<DocsHomeIcon name="bold" size={16} />}
                        label={t("toolbar.bold")}
                        onClick={() => onPatch({ bold: noteBold ? null : true })}
                        testId="whiteboard-ribbon-sticky-bold"
                      />
                    </OfficeHomeCommandRow>
                  </OfficeHomeCommandStack>
                </OfficeHomeRibbonGroup>
              ),
            },
            ...arrangeParts,
          ]}
        />
        {backToCompact}
      </div>
    );
  }

  if (kind === "ink") {
    const strokes = elements.flatMap((element) =>
      Array.isArray(element.data.strokes)
        ? (element.data.strokes as { color?: string; width?: number }[])
        : [],
    );
    const color =
      strokes.length &&
      strokes.every((stroke) => stroke.color === strokes[0]!.color)
        ? strokes[0]!.color
        : undefined;
    const width =
      strokes.length &&
      strokes.every((stroke) => stroke.width === strokes[0]!.width)
        ? strokes[0]!.width
        : undefined;
    return (
      <div
        className={`${styles.ribbon} office-ribbon-skin`}
        data-whiteboard-toolbar=""
        role="toolbar"
        aria-label={t("mrnoteWorkspace.whiteboard.formatRibbon")}
        data-testid="whiteboard-ribbon"
        data-ribbon-kind="ink"
        data-state={props.motionState ?? "open"}
        style={ribbonPlace}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <RibbonParts
          parts={[
            {
              id: "ink-pens",
              label: t("toolbar.ribbonDrawPens"),
              icon: <span className={styles.ribbonInkColor} />,
              node: (
                <OfficeHomeRibbonGroup
                  label={t("toolbar.ribbonDrawPens")}
                  testId="whiteboard-ribbon-ink-pens-group"
                >
                  <OfficeHomeCommandRow>
                    <DropdownMenu
                      modal={false}
                      open={fontColorOpen}
                      onOpenChange={setFontColorOpen}
                    >
                      <DropdownMenuTrigger asChild>
                        <OfficeHomeMenuTrigger
                          disabled={!editable}
                          hasMenuIndicator
                          icon={
                            <span
                              className={styles.ribbonInkColor}
                              style={{
                                ["--ribbon-font-color" as string]:
                                  color ?? "#1f2328",
                              }}
                            />
                          }
                          label={t("toolbar.drawInkColor")}
                          testId="whiteboard-ribbon-ink-color"
                          variant="large"
                        />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent
                        align="start"
                        className="note-editor-toolbar-menu"
                      >
                        <CanvasRibbonPalette
                          value={color}
                          labels={paletteLabels}
                          onPick={(picked) => {
                            if (picked) props.onInkStyle?.({ color: picked });
                            setFontColorOpen(false);
                          }}
                          testIdPrefix="whiteboard-ribbon-ink-color-palette"
                        />
                      </DropdownMenuContent>
                    </DropdownMenu>
                    <DropdownMenu modal={false}>
                      <DropdownMenuTrigger asChild>
                        <OfficeHomeMenuTrigger
                          disabled={!editable}
                          hasMenuIndicator
                          icon={
                            <span
                              className={styles.ribbonInkWidth}
                              style={{
                                ["--ink-width" as string]: `${Math.min(8, Math.max(1, width ?? 2))}px`,
                              }}
                            />
                          }
                          label={t("toolbar.drawInkWidth")}
                          testId="whiteboard-ribbon-ink-width"
                          variant="large"
                        />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent
                        align="start"
                        className="note-editor-toolbar-menu"
                      >
                        {[1, 2, 3, 5, 8, 12].map((value) => (
                          <DropdownMenuItem
                            key={value}
                            onSelect={() =>
                              props.onInkStyle?.({ width: value })
                            }
                            data-testid={`whiteboard-ribbon-ink-width-${value}`}
                            data-checked={width === value || undefined}
                          >
                            <span
                              className={styles.ribbonInkWidth}
                              style={{
                                ["--ink-width" as string]: `${Math.min(8, value)}px`,
                              }}
                              aria-hidden="true"
                            />
                            {value} px
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </OfficeHomeCommandRow>
                </OfficeHomeRibbonGroup>
              ),
            },
            {
              id: "ink-convert",
              label: t("toolbar.drawConvert"),
              icon: <OfficeSemanticIcon semanticId="shape.change" size={24} />,
              node: (
                <OfficeHomeRibbonGroup
                  label={t("toolbar.drawConvert")}
                  testId="whiteboard-ribbon-ink-convert-group"
                >
                  <OfficeHomeCommandStack>
                    <OfficeHomeCommand
                      disabled={!editable}
                      icon={
                        <OfficeSemanticIcon
                          semanticId="shape.change"
                          size={16}
                        />
                      }
                      label={t("toolbar.drawInkToShape")}
                      onClick={() => props.onInkConvert?.("shape")}
                      testId="whiteboard-ribbon-ink-to-shape"
                      variant="compact"
                    />
                    <OfficeHomeCommand
                      disabled={!editable}
                      icon={<DocsHomeIcon name="alignLeft" size={16} />}
                      label={t("toolbar.drawInkToText")}
                      onClick={() => props.onInkConvert?.("text")}
                      testId="whiteboard-ribbon-ink-to-text"
                      variant="compact"
                    />
                    <OfficeHomeCommand
                      disabled={!editable}
                      icon={
                        <span className={styles.ribbonGlyph} aria-hidden="true">
                          π
                        </span>
                      }
                      label={t("toolbar.drawInkToMath")}
                      onClick={() => props.onInkConvert?.("math")}
                      testId="whiteboard-ribbon-ink-to-math"
                      variant="compact"
                    />
                  </OfficeHomeCommandStack>
                </OfficeHomeRibbonGroup>
              ),
            },
            {
              id: "ink-notice",
              label: t("toolbar.drawConvert"),
              icon: <OfficeSemanticIcon semanticId="shape.change" size={24} />,
              node: (
                <>
                  {" "}
                  {props.inkNotice ? (
                    <span
                      className={styles.ribbonNotice}
                      role="status"
                      data-testid="whiteboard-ribbon-ink-notice"
                    >
                      {props.inkNotice}
                    </span>
                  ) : null}
                </>
              ),
            },
            ...arrangeParts,
          ]}
        />
      </div>
    );
  }

  // a SmartArt's part: the shared SmartArt Design tab (Create Graphic, Layouts, SmartArt Styles, Reset), then Arrange
  if (kind === "smartart") {
    const art = elements[0]!;
    const nodes = (
      Array.isArray(art.data.nodes) ? art.data.nodes : []
    ) as Record<string, unknown>[];
    const one = elements.length === 1;
    const pane = Boolean(props.textPaneOpen);
    // one shape of it selected (a second click): Create Graphic acts on that shape, as PowerPoint's does
    const item =
      one && typeof props.smartArtItem === "number" ? props.smartArtItem : null;
    const nodeOp = (op: SmartArtNodeOp) => {
      if (item === null) return;
      const next = smartArtNodesAfter(art.data.nodes, item, op);
      if (!next) return;
      // the shape stays selected where it went (a new one: the new one)
      const flat = (list: SmartArtTreeNode[], out: SmartArtTreeNode[] = []) => {
        for (const each of list) {
          out.push(each);
          if (each.children) flat(each.children, out);
        }
        return out;
      };
      const before = flat(
        JSON.parse(JSON.stringify(nodes)) as SmartArtTreeNode[],
      );
      const after = flat(next);
      const moved = before[item]
        ? after.findIndex(
            (each) =>
              each.text === before[item]!.text &&
              JSON.stringify(each.children ?? []) !== undefined,
          )
        : -1;
      const fresh =
        op === "after" || op === "before" || op === "above" || op === "below"
          ? after.findIndex(
              (each, index) =>
                each.text === "" &&
                (before[index]?.text !== "" || index >= before.length),
            )
          : moved;
      props.onSmartArtNodes?.(next, fresh >= 0 ? fresh : null);
    };
    const applies = (op: SmartArtNodeOp) =>
      editable &&
      item !== null &&
      smartArtNodeOpApplies(art.data.nodes, item, op);
    const diagram: OfficeSmartArtDesignTabDiagram = {
      kind: (canonicalSmartArtKind(String(art.data.layout)) ??
        "list.basic") as SmartArtKind,
      styleId: (typeof art.data.style === "string"
        ? art.data.style
        : null) as SmartArtStyleId | null,
      layoutUrn:
        typeof art.data.layout_urn === "string" ? art.data.layout_urn : null,
      members: [],
      writable: editable && one,
      hasOutline: true,
      textPaneOpen: pane,
      // Promote / Demote act on the selected shape, or on the line being written in the text pane
      canPromote: item !== null ? applies("promote") : editable && pane,
      canDemote: item !== null ? applies("demote") : editable && pane,
      hasSelectedItem: item !== null,
      commands: {
        addAfter: editable && one,
        addBefore: editable && one,
        addAbove: applies("above"),
        addBelow: applies("below"),
        addAssistant: false,
        addBullet: false,
        orgChartLayout: false,
        promote: item !== null ? applies("promote") : editable && pane,
        demote: item !== null ? applies("demote") : editable && pane,
        moveUp: false,
        moveDown: false,
      },
      colorsId: typeof art.data.colors === "string" ? art.data.colors : null,
      colors: smartArtPaint(art),
      onToggleTextPane: () => props.onToggleTextPane?.(),
      onPromote: () =>
        item !== null ? nodeOp("promote") : requestSmartArtIndent(-1),
      onDemote: () =>
        item !== null ? nodeOp("demote") : requestSmartArtIndent(1),
      onRightToLeft: () => undefined,
      onChangeLayout: (layout, layoutUrn) =>
        onPatch({ layout, layout_urn: layoutUrn ?? null }),
      // a deck graphic (CANVAS-PPT-PORT P2) is restyled by the shared engine with the deck's own arguments
      onChangeColors: (colors, paint, variantId) =>
        onPatch(
          art.data.deck
            ? { deck_restyle: { colors, nodePaint: paint ?? null, variantId: variantId ?? null } }
            : smartArtColorsPatch(colors, variantId ?? null),
        ),
      onChangeStyle: (styleId) =>
        onPatch(art.data.deck ? { deck_restyle: { styleId } } : { style: styleId }),
      onReset: () => onPatch({ style: null, colors: null, paint: null }),
      onAltText: () => props.onAltText(),
      // a deck SmartArt converts as PowerPoint's does (CANVAS-PPT-PORT P5)
      ...(art.data.deck && props.onSmartArtConvert
        ? { onConvertToShapes: () => props.onSmartArtConvert?.("shapes"), onConvertToText: () => props.onSmartArtConvert?.("text") }
        : {}),
      onAddShape: (position) => {
        if (
          item !== null &&
          (position === "after" ||
            position === "before" ||
            position === "above" ||
            position === "below")
        )
          nodeOp(position);
        else
          onPatch({
            nodes:
              position === "before"
                ? [{ text: "" }, ...nodes]
                : [...nodes, { text: "" }],
          });
      },
    };
    
    // the commands a SmartArt is told most; the rest under More > All options
    if (quickOn) {
      const designGroup = (group: "layouts" | "styles") => (
        <OfficeSmartArtDesignTab
          testIdPrefix="whiteboard-quick-smartart"
          ribbon="canvas"
          application="presentation"
          labels={smartArtLabels}
          diagram={diagram}
          preserved={null}
          placeholders={smartArtPlaceholders}
          groups={[group]}
        />
      );
      return quickBar(
        <>
          <QuickFold label={smartArtLabels.layoutsGroupLabel ?? t("presentation.smartartContext.layoutsGroup")} icon={<OfficeSemanticIcon semanticId="shape.change" size={18} />} disabled={!editable || !one} testId="whiteboard-quick-smartart-layouts">
            {designGroup("layouts")}
          </QuickFold>
          <QuickFold label={smartArtLabels.stylesGroup} icon={<OfficeSemanticIcon semanticId="shape.fill" size={18} />} disabled={!editable || !one} testId="whiteboard-quick-smartart-styles">
            {designGroup("styles")}
          </QuickFold>
          <QuickButton
            label={smartArtLabels.addShape}
            icon={<OfficeSemanticIcon semanticId="action.addBox" size={18} />}
            disabled={!editable || !one}
            onClick={() => diagram.onAddShape?.("after")}
            testId="whiteboard-quick-smartart-add"
          />
          <QuickButton
            label={smartArtLabels.textPane}
            icon={<OfficeSemanticIcon semanticId="text.paragraphMark" size={18} />}
            active={pane}
            disabled={!one}
            onClick={() => props.onToggleTextPane?.()}
            testId="whiteboard-quick-smartart-text-pane"
          />
        </>,
      );
    }
    return (
      <div
        className={`${styles.ribbon} office-ribbon-skin`}
        data-whiteboard-toolbar=""
        role="toolbar"
        aria-label={t("mrnoteWorkspace.whiteboard.formatRibbon")}
        data-testid="whiteboard-ribbon"
        data-ribbon-kind="smartart"
        data-state={props.motionState ?? "open"}
        style={ribbonPlace}
        onPointerDown={(event) => event.stopPropagation()}
        // (a press on a command keeps the focus in the text pane: Promote / Demote act on the line being written)
        onMouseDown={(event) => {
          if ((event.target as Element).closest("button"))
            event.preventDefault();
        }}
      >
        <RibbonParts
          parts={[
            
            // fold and ran past the ribbon); Layouts and SmartArt Styles first, so the wide Create Graphic folds before them
            {
              id: "smartart-design",
              label: smartArtLabels.layoutsGroupLabel ?? t("presentation.smartartContext.layoutsGroup"),
              icon: <OfficeSemanticIcon semanticId="shape.change" size={24} />,
              node: (
                <OfficeSmartArtDesignTab
                  testIdPrefix="whiteboard-ribbon-smartart"
                  ribbon="canvas"
                  application="presentation"
                  labels={smartArtLabels}
                  diagram={diagram}
                  preserved={null}
                  placeholders={smartArtPlaceholders}
                  groups={["layouts"]}
                />
              ),
            },
            {
              id: "smartart-styles",
              label: smartArtLabels.stylesGroup,
              icon: <OfficeSemanticIcon semanticId="shape.outline" size={24} />,
              node: (
                <OfficeSmartArtDesignTab
                  testIdPrefix="whiteboard-ribbon-smartart"
                  ribbon="canvas"
                  application="presentation"
                  labels={smartArtLabels}
                  diagram={diagram}
                  preserved={null}
                  placeholders={smartArtPlaceholders}
                  groups={["styles"]}
                />
              ),
            },
            {
              id: "smartart-create",
              label: smartArtLabels.createGraphicGroup,
              icon: <OfficeSemanticIcon semanticId="shape.change" size={24} />,
              node: (
                <OfficeSmartArtDesignTab
                  testIdPrefix="whiteboard-ribbon-smartart"
                  ribbon="canvas"
                  application="presentation"
                  labels={smartArtLabels}
                  diagram={diagram}
                  preserved={null}
                  placeholders={smartArtPlaceholders}
                  groups={["create"]}
                />
              ),
            },
            {
              id: "smartart-reset",
              label: smartArtLabels.resetGroupLabel,
              icon: <OfficeSemanticIcon semanticId="object.align" size={24} />,
              node: (
                <OfficeSmartArtDesignTab
                  testIdPrefix="whiteboard-ribbon-smartart"
                  ribbon="canvas"
                  application="presentation"
                  labels={smartArtLabels}
                  diagram={diagram}
                  preserved={null}
                  placeholders={smartArtPlaceholders}
                  groups={["shapes", "reset"]}
                />
              ),
            },
            {
              id: "smartart-shape",
              label: t("presentation.home.shapeStyles"),
              icon: <OfficeSemanticIcon semanticId="shape.outline" size={24} />,
              node: (
                <>
                  {" "}
                  {item !== null ? (
                    // SmartArt Format on the selected shape: its own Shape Styles, Fill and Outline (PowerPoint's)
                    <OfficeShapeFormatTab
                      adapter={nodeAdapter(item)}
                      testIdPrefix="whiteboard-ribbon-smartart-shape"
                      groups={["shapeStyles"]}
                      ribbon="canvas"
                    />
                  ) : null}
                </>
              ),
            },
            ...arrangeParts,
          ]}
        />
        {backToCompact}
      </div>
    );
  }

  // a shape's part: Shape Styles (gallery, fill, outline, effects), Edit Text, the bar's own commands
  if (kind === "shape") {
    return (
      <div
        className={`${styles.ribbon} office-ribbon-skin`}
        data-whiteboard-toolbar=""
        role="toolbar"
        aria-label={t("mrnoteWorkspace.whiteboard.formatRibbon")}
        data-testid="whiteboard-ribbon"
        data-ribbon-kind="shape"
        data-state={props.motionState ?? "open"}
        style={ribbonPlace}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <RibbonParts
          parts={[
            // Insert Shapes' Edit Shape > Change Shape (PowerPoint's Shape Format, first group; P5)
            {
              id: "shape-insert",
              label: t("presentation.ui.shapeFormat.editShape"),
              icon: <OfficeSemanticIcon semanticId="shape.change" size={24} />,
              node: (
                <OfficeShapeFormatTab
                  
                  adapter={{ ...adapter, changeShapeSubmenu: true, insert: { ...adapter.insert, quick: <></> } }}
                  testIdPrefix="whiteboard-ribbon"
                  groups={["insert"]}
                  ribbon="canvas"
                />
              ),
            },
            {
              id: "shape-styles",
              label: t("presentation.home.shapeStyles"),
              icon: <OfficeSemanticIcon semanticId="shape.outline" size={24} />,
              node: (
                <OfficeShapeFormatTab
                  adapter={adapter}
                  testIdPrefix="whiteboard-ribbon"
                  groups={["shapeStyles"]}
                  ribbon="canvas"
                />
              ),
            },
            {
              id: "shape-text",
              label: t("presentation.ui.shapeFormat.text"),
              icon: <DocsHomeIcon name="alignLeft" size={24} />,
              node: (
                <OfficeHomeRibbonGroup
                  label={t("presentation.ui.shapeFormat.text")}
                  testId="whiteboard-ribbon-shape-text-group"
                >
                  <OfficeHomeCommand
                    disabled={!editable || elements.length !== 1}
                    icon={<DocsHomeIcon name="alignLeft" size={20} />}
                    label={t("presentation.smartartContext.menu.editText")}
                    onClick={props.onEditText}
                    testId="whiteboard-ribbon-edit-text"
                    variant="large"
                  />
                  {convertToSmartArt}
                </OfficeHomeRibbonGroup>
              ),
            },
            ...arrangeParts,
          ]}
        />
        {backToCompact}
      </div>
    );
  }

  const toggle = (
    key: "bold" | "italic" | "underline",
    label: string,
    icon: "bold" | "italic" | "underline",
  ) => (
    <OfficeHomeCommand
      key={key}
      active={
        formats.every((each) => each[key])
          ? true
          : // (the words selected while writing: a button not lit where they differ, as PowerPoint's)
            !written && formats.some((each) => each[key])
            ? "mixed"
            : false
      }
      disabled={disabled}
      icon={<DocsHomeIcon name={icon} size={16} />}
      label={label}
      onClick={() =>
        onPatch({ [key]: formats.every((each) => each[key]) ? null : true })
      }
      testId={`whiteboard-ribbon-${key}`}
      variant="icon"
    />
  );
  const align = (
    value: "left" | "center" | "right",
    icon: "alignLeft" | "alignCenter" | "alignRight",
    label: string,
  ) => (
    <OfficeHomeCommand
      key={value}
      active={formats.every((each) => each.align === value)}
      disabled={disabled}
      icon={<DocsHomeIcon name={icon} size={16} />}
      label={label}
      onClick={() => onPatch({ align: value })}
      testId={`whiteboard-ribbon-align-${value}`}
      variant="icon"
    />
  );

  const fontColor: ReactNode = (
    <DropdownMenu
      modal={false}
      open={fontColorOpen}
      onOpenChange={setFontColorOpen}
    >
      <DropdownMenuTrigger asChild>
        <OfficeHomeMenuTrigger
          disabled={disabled}
          hasMenuIndicator
          icon={
            <span
              className={styles.ribbonFontColor}
              style={{
                ["--ribbon-font-color" as string]:
                  first &&
                  same("textFill") &&
                  first.textFill &&
                  first.textFill !== "none"
                    ? first.textFill
                    : "#1f2328",
              }}
            >
              A
            </span>
          }
          label={t("toolbar.textColor")}
          testId="whiteboard-ribbon-font-color"
          variant="icon"
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="note-editor-toolbar-menu">
        <CanvasRibbonPalette
          value={
            first?.textFill && first.textFill !== "none"
              ? first.textFill
              : undefined
          }
          labels={paletteLabels}
          onPick={(color) => {
            onPatch({ text_fill: color ?? "none" });
            setFontColorOpen(false);
          }}
          testIdPrefix="whiteboard-ribbon-font-color-palette"
        />
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <div
      className={`${styles.ribbon} office-ribbon-skin`}
      data-whiteboard-toolbar=""
      role="toolbar"
      aria-label={t("mrnoteWorkspace.whiteboard.formatRibbon")}
      data-testid="whiteboard-ribbon"
      data-ribbon-kind={kind}
      data-state={props.motionState ?? "open"}
      style={ribbonPlace}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <RibbonParts
        parts={[
          {
            id: "font",
            label: t("toolbar.fontFamily"),
            icon: <DocsHomeIcon name="bold" size={24} />,
            node: (
              <OfficeHomeRibbonGroup
                label={t("toolbar.fontFamily")}
                testId="whiteboard-ribbon-font-group"
              >
                <OfficeHomeCommandStack>
                  <OfficeHomeCommandRow>
                    <RibbonFontFamilyPicker
                      label={t("toolbar.fontFamily")}
                      activeLabel={
                        first && same("font")
                          ? first.font
                            ? familyName(first.font)
                            : defaultFaces
                          : ""
                      }
                      activeFontFamily={
                        first && same("font")
                          ? (first.font ?? undefined)
                          : undefined
                      }
                      mixed={!same("font")}
                      disabled={disabled}
                      testId="whiteboard-ribbon-font-family"
                      preferenceScope="canvas"
                      labels={{
                        browse: t("toolbar.fontPickerBrowse"),
                        search: t("toolbar.fontPickerSearch"),
                        searchPlaceholder: t(
                          "toolbar.fontPickerSearchPlaceholder",
                        ),
                        recent: t("toolbar.recentFonts"),
                        pinned: t("toolbar.fontPickerPinned"),
                        officeFonts: t("toolbar.fontPickerOfficeFonts"),
                        allFonts: t("toolbar.fontPickerAllFonts"),
                        pin: t("toolbar.fontPickerPin"),
                        unpin: t("toolbar.fontPickerUnpin"),
                        available: t("toolbar.fontPickerAvailable"),
                        missing: t("toolbar.fontPickerMissing"),
                        unverified: t("toolbar.fontPickerUnverified"),
                        browseUnsupported: t(
                          "toolbar.fontPickerBrowseUnsupported",
                        ),
                        browseDenied: t("toolbar.fontPickerBrowseDenied"),
                        browseFailed: t("toolbar.fontPickerBrowseFailed"),
                        noResults: t("toolbar.fontPickerNoResults"),
                        variants: t("toolbar.fontPickerVariants"),
                        mixed: t("toolbar.fontPickerMixed"),
                      }}
                      sections={[
                        {
                          id: "latin",
                          label: t("toolbar.fontFamilyLatinGroup"),
                          options: latin.map((family, index) => ({
                            id: `latin-${index}`,
                            label: familyName(family),
                            value: family,
                            previewFamily: family,
                            selected: first?.font === family,
                            testId: `whiteboard-ribbon-font-family-latin-${index}`,
                          })),
                        },
                        {
                          id: "cjk",
                          label: t("toolbar.fontCjkFamily"),
                          options: CJK_FONT_FAMILY_VALUES.map(
                            (family, index) => ({
                              id: `cjk-${index}`,
                              label: familyName(family),
                              value: family,
                              previewFamily: family,
                              selected: first?.font === family,
                              testId: `whiteboard-ribbon-font-family-cjk-${index}`,
                            }),
                          ),
                        },
                      ]}
                      onSelect={(value) => onPatch({ font: value })}
                    />
                    <RibbonValueCombobox
                      testId="whiteboard-ribbon-font-size"
                      label={t("presentation.runFontSize")}
                      placeholder={t("toolbar.fontSize")}
                      inputMode="decimal"
                      className="note-editor-ribbon-value-combobox--font-size"
                      selectOnFocus
                      {...sizeBox("text", sizePt === null ? "" : String(sizePt))}
                      mixed={sizePt === null}
                      disabled={disabled}
                      options={FONT_SIZES}
                      onRememberSelection={() => undefined}
                      onCommit={(value) => {
                        setSizeDraft(null);
                        const pt = parseOfficeFontSizeInput(
                          value,
                          "powerpoint",
                        );
                        if (pt === undefined || pt < 3 || pt > 300)
                          return false;
                        onPatch({
                          font_size: Math.round(pt * PX_PER_PT * 10) / 10,
                        });
                        return true;
                      }}
                    />
                  </OfficeHomeCommandRow>
                  <OfficeHomeCommandRow>
                    {toggle("bold", t("toolbar.bold"), "bold")}
                    {toggle("italic", t("toolbar.italic"), "italic")}
                    {toggle("underline", t("toolbar.underline"), "underline")}
                    <OfficeHomeCommand
                      disabled={disabled || !first}
                      icon={
                        <span className={styles.ribbonGlyph} aria-hidden="true">
                          A<sup>+</sup>
                        </span>
                      }
                      label={t("toolbar.growFont")}
                      onClick={() =>
                        first &&
                        onPatch({
                          font_size: Math.min(
                            400,
                            Math.round(first.sizePx * 1.1 * 10) / 10,
                          ),
                        })
                      }
                      testId="whiteboard-ribbon-grow-font"
                      variant="icon"
                    />
                    {fontColor}
                  </OfficeHomeCommandRow>
                </OfficeHomeCommandStack>
              </OfficeHomeRibbonGroup>
            ),
          },
          {
            id: "paragraph",
            label: t("toolbar.paragraph"),
            icon: <DocsHomeIcon name="alignLeft" size={24} />,
            node: (
              <OfficeHomeRibbonGroup
                label={t("toolbar.paragraph")}
                testId="whiteboard-ribbon-paragraph-group"
              >
                <OfficeHomeCommandStack>
                  {/* Bullets, Numbering and list level first, as PowerPoint's Paragraph group (a deck text box) */}
                  {listControls ? <OfficeHomeCommandRow>{listControls}</OfficeHomeCommandRow> : null}
                  <OfficeHomeCommandRow>
                    {align("left", "alignLeft", t("toolbar.alignLeft"))}
                    {align("center", "alignCenter", t("toolbar.alignCenter"))}
                    {align("right", "alignRight", t("toolbar.alignRight"))}
                  </OfficeHomeCommandRow>
                  <OfficeHomeCommandRow>
                    <DropdownMenu modal={false}>
                      <DropdownMenuTrigger asChild>
                        <OfficeHomeMenuTrigger
                          disabled={disabled}
                          hasMenuIndicator
                          icon={<DocsHomeIcon name="lineSpacing" size={16} />}
                          label={t("toolbar.lineSpacing")}
                          testId="whiteboard-ribbon-line-spacing"
                          variant="icon"
                        />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent
                        align="start"
                        className="note-editor-toolbar-menu"
                      >
                        {LINE_SPACINGS.map((value) => (
                          <DropdownMenuItem
                            key={value}
                            onSelect={() => onPatch({ line_height: value })}
                            data-testid={`whiteboard-ribbon-line-spacing-${value}`}
                            data-checked={
                              formats.every(
                                (each) => each.lineHeight === value,
                              ) || undefined
                            }
                          >
                            {value.toFixed(value === 1.15 ? 2 : 1)}
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuContent>
                    </DropdownMenu>
                    {/* Convert to SmartArt ends the Paragraph group, as on PowerPoint's Home tab */}
                    {convertToSmartArt}
                  </OfficeHomeCommandRow>
                </OfficeHomeCommandStack>
              </OfficeHomeRibbonGroup>
            ),
          },
          {
            id: "wordart",
            label: t("presentation.ui.shapeFormat.wordArtStyles"),
            icon: <OfficeSemanticIcon semanticId="text.fontColor" size={24} />,
            node: (
              <OfficeShapeFormatTab
                adapter={adapter}
                testIdPrefix="whiteboard-ribbon"
                groups={["wordArt"]}
                ribbon="canvas"
              />
            ),
          },
          ...arrangeParts,
        ]}
      />
      {backToCompact}
    </div>
  );
}
