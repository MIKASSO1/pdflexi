import { useState } from "react";

export type Overlay = {
  id: number;
  page: number;
  text: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  size: number;
  color: string;
  x: number;
  y: number;
  font: string;
  align: string;
  highlight: string;
};

/**
 * Everything a user can put on a page: overlays and their current style, the selected
 * text and paragraph, the inline editor and the text toolbar (strike / case).
 */
export function useWorkspaceAnnotations() {
  const [overlays, setOverlays] = useState<Overlay[]>([]);
  const [overlayText, setOverlayText] = useState("");
  const [overlayBold, setOverlayBold] = useState(false);
  const [overlayItalic, setOverlayItalic] = useState(false);
  const [overlayUnderline, setOverlayUnderline] = useState(false);
  const [overlaySize, setOverlaySize] = useState(14);
  const [overlayColor, setOverlayColor] = useState("#111111");
  const [overlayFont, setOverlayFont] = useState("Inter, sans-serif");
  const [overlayAlign, setOverlayAlign] = useState<"left" | "center" | "right">(
    "left",
  );
  const [overlayHighlight, setOverlayHighlight] = useState("transparent");
  const [overlayDraft, setOverlayDraft] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const [textStrike, setTextStrike] = useState(false);
  const [textCase, setTextCase] = useState<"normal" | "upper" | "lower">(
    "normal",
  );
  const [textSelected, setTextSelected] = useState(false);
  const [editingLine, setEditingLine] = useState<number | null>(null);
  const [selectedPara, setSelectedPara] = useState<number | null>(null);
  const [manualOpen, setManualOpen] = useState(false);
  const [panMode, setPanMode] = useState(false);

  return {
    overlays,
    setOverlays,
    overlayText,
    setOverlayText,
    overlayBold,
    setOverlayBold,
    overlayItalic,
    setOverlayItalic,
    overlayUnderline,
    setOverlayUnderline,
    overlaySize,
    setOverlaySize,
    overlayColor,
    setOverlayColor,
    overlayFont,
    setOverlayFont,
    overlayAlign,
    setOverlayAlign,
    overlayHighlight,
    setOverlayHighlight,
    overlayDraft,
    setOverlayDraft,
    textStrike,
    setTextStrike,
    textCase,
    setTextCase,
    textSelected,
    setTextSelected,
    editingLine,
    setEditingLine,
    selectedPara,
    setSelectedPara,
    manualOpen,
    setManualOpen,
    panMode,
    setPanMode,
  };
}
