// Made by Farbod Yekta.
/* CytoMorph Lab - React Native (Expo) companion.
 * Generates the synthetic slides, runs the shared segmentation + morphometry engine on the device,
 * and shows slide summaries, per-cell scores, reference ranges, and Pro unlock.
 *
 * For Research & Educational Use Only — Not for Clinical Diagnosis. */
import React, { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, SafeAreaView, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { StatusBar } from "expo-status-bar";

import db from "./data/slides.json";
import { analyzeImage, generateSlide } from "./src/morphology";
import { loadJSON, saveJSON } from "./src/storage";
import ProGate from "./src/pro-gate";

const Pro = ProGate.ClayFolksPro || ProGate;
const FREE_SLIDES = ["benign-epithelial", "severe-nuclear-atypia"];
const C = { bg: "#0a1418", panel: "#0f1d23", panel2: "#152830", line: "rgba(120,200,210,0.18)", fg: "#e6f4f5", muted: "#8fb0b8", accent: "#14b8a6", accent2: "#22d3ee", ok: "#34d399", warn: "#f59e0b", bad: "#f43f5e" };
const TABS = [["slides", "Slides"], ["results", "Results"], ["cells", "Cells"], ["pro", "Pro"]];

export default function App() {
  const [tab, setTab] = useState("slides");
  const [slideId, setSlideId] = useState("benign-epithelial");
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const [key, setKey] = useState("");
  const [msg, setMsg] = useState("");
  const ctl = useMemo(() => Pro.createController({ app: "cytomorph-lab", storage: {
    getItem: (k) => { const v = loadJSON(k, null); return v == null ? null : String(v); },
    setItem: (k, v) => saveJSON(k, v),
    removeItem: (k) => saveJSON(k, null),
  } }), []);
  useEffect(() => { setUnlocked(ctl.isUnlocked()); }, [ctl]);

  const slide = db.slides.find((s) => s.id === slideId);

  const run = (id) => {
    if (!unlocked && !FREE_SLIDES.includes(id)) { setTab("pro"); setMsg("That slide is part of Pro."); return; }
    setSlideId(id);
    setBusy(true);
    setTab("results");
    setTimeout(() => {
      const s = db.slides.find((x) => x.id === id);
      const img = generateSlide(s, 480, 360);
      const r = analyzeImage(img, {}, db);
      setResult(r);
      setBusy(false);
    }, 30);
  };

  const activate = () => {
    const r = ctl.activate(key);
    setMsg(r.message);
    setUnlocked(ctl.isUnlocked());
    if (r.ok) setKey("");
  };

  return (
    <SafeAreaView style={st.safe}>
      <StatusBar style="light" />
      <View style={st.disclaimer}><Text style={st.disclaimerText}>For Research &amp; Educational Use Only — Not for Clinical Diagnosis.</Text></View>
      <View style={st.header}>
        <Text style={st.h1}>CytoMorph <Text style={{ color: C.accent2 }}>Lab</Text></Text>
        <Text style={st.sub}>{unlocked ? "Pro unlocked" : "Free tier · 2 built-in slides"}</Text>
      </View>
      <View style={st.tabs}>
        {TABS.map(([id, label]) => (
          <TouchableOpacity key={id} onPress={() => setTab(id)} style={[st.tab, tab === id && st.tabOn]}>
            <Text style={[st.tabText, tab === id && st.tabTextOn]}>{label}</Text>
          </TouchableOpacity>
        ))}
      </View>
      <ScrollView contentContainerStyle={st.body}>
        {tab === "slides" && db.slides.map((s) => {
          const locked = !unlocked && !FREE_SLIDES.includes(s.id);
          return (
            <TouchableOpacity key={s.id} style={[st.card, s.id === slideId && st.cardOn]} onPress={() => run(s.id)}>
              <Text style={st.h3}>{s.name} {locked ? "🔒 Pro" : ""}</Text>
              <Text style={st.sub}>{s.description}</Text>
            </TouchableOpacity>
          );
        })}
        {tab === "results" && (
          <View style={st.card}>
            <Text style={st.h2}>{slide ? slide.name : ""}</Text>
            {busy && <ActivityIndicator color={C.accent2} />}
            {!busy && !result && <Text style={st.sub}>Choose a slide to analyze.</Text>}
            {!busy && result && (
              <View>
                <Text style={[st.risk, { color: result.summary.atypiaRiskIndex <= 35 ? C.ok : result.summary.atypiaRiskIndex <= 62 ? C.warn : C.bad }]}>{result.summary.atypiaRiskIndex}</Text>
                <Text style={st.sub}>Atypia Risk Index · {result.summary.slideClassLabel}</Text>
                <Row k="Nuclei detected" v={result.summary.cellCount} />
                <Row k="Mean N:C ratio" v={result.summary.meanNcRatio.toFixed(2)} />
                {unlocked ? (
                  <View>
                    <Row k="Mean chromatin heterogeneity" v={result.summary.meanChromatin.toFixed(2)} />
                    <Row k="Mean circularity" v={result.summary.meanCircularity.toFixed(2)} />
                    <Row k="Boundary irregularity" v={result.summary.meanBoundaryIrregularity.toFixed(2)} />
                    <Row k="Pleomorphism index" v={result.summary.pleomorphismIndex.toFixed(2)} />
                    <Row k="Mitotic figures" v={result.summary.mitoticCount} />
                  </View>
                ) : <Text style={st.sub}>🔒 Chromatin, circularity, boundary irregularity, and pleomorphism are Pro.</Text>}
                <Row k="Benign / atypical / suspicious" v={result.summary.benignCount + " / " + result.summary.atypicalCount + " / " + result.summary.suspiciousCount} />
              </View>
            )}
          </View>
        )}
        {tab === "cells" && (
          <View style={st.card}>
            <Text style={st.h2}>Detected cells</Text>
            {!result && <Text style={st.sub}>Analyze a slide first.</Text>}
            {result && result.cells.slice(0, 40).map((c) => (
              <View key={c.id} style={st.cellRow}>
                <Text style={st.cellId}>#{c.id}</Text>
                <Text style={st.cellText}>N:C {c.ncRatio.toFixed(2)}{unlocked ? " · chrom " + c.chromatinHeterogeneity.toFixed(2) + " · circ " + c.circularity.toFixed(2) : ""}</Text>
                <Text style={[st.cellScore, { color: c.classification === "benign" ? C.ok : c.classification === "atypical" ? C.warn : C.bad }]}>{c.atypiaScore}</Text>
              </View>
            ))}
            {unlocked && result && result.cells[0] && <Text style={st.explain}>{result.cells.slice().sort((a, b) => b.atypiaScore - a.atypiaScore)[0].explanation}</Text>}
          </View>
        )}
        {tab === "pro" && (
          <View style={st.card}>
            <Text style={st.h2}>Unlock Pro</Text>
            <Text style={st.sub}>Free: 2 slides, segmentation, and N:C readout. Pro: all 6 slides, full morphometry, and explanations. Image upload, overlays, tuning, and exports are on the web app.</Text>
            <TextInput style={st.input} value={key} onChangeText={setKey} autoCapitalize="characters" placeholder="CF-CML-XXXX-XXXX-XXXX or All-Access key" placeholderTextColor={C.muted} />
            <View style={st.row}>
              <TouchableOpacity style={st.btn} onPress={activate}><Text style={st.btnText}>Activate</Text></TouchableOpacity>
              <TouchableOpacity style={[st.btn, st.ghost]} onPress={() => { ctl.lock(); setUnlocked(false); setMsg("Locked."); }}><Text style={st.btnText}>Clear / Lock</Text></TouchableOpacity>
            </View>
            {!!msg && <Text style={st.sub}>{msg}</Text>}
            <Text style={st.sub}>Get CytoMorph Lab Pro ($4.99) at payhip.com/b/y7GnI, Bundle 2 with 10 new apps ($24.99) at payhip.com/b/SZ2GI, or the $29.99 ClayFolks All-Access Pass at payhip.com/b/DQT94</Text>
          </View>
        )}
        {tab === "slides" && (
          <View style={st.card}>
            <Text style={st.h2}>Reference ranges</Text>
            {Object.entries(db.referenceRanges).map(([k, v]) => (
              <Row key={k} k={k} v={"benign " + v.benign.join("–") + " · suspicious " + v.suspicious.join("–")} />
            ))}
          </View>
        )}
        <Text style={st.footer}>CytoMorph Lab · ClayFolks</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

function Row({ k, v }) {
  return (
    <View style={st.kv}><Text style={st.sub}>{k}</Text><Text style={st.kvV}>{String(v)}</Text></View>
  );
}

const st = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg },
  disclaimer: { backgroundColor: "rgba(245,158,11,0.18)", paddingVertical: 6, paddingHorizontal: 12 },
  disclaimerText: { color: "#fde68a", textAlign: "center", fontSize: 12, fontWeight: "700" },
  header: { paddingHorizontal: 18, paddingTop: 12 },
  h1: { color: C.fg, fontSize: 24, fontWeight: "800" },
  h2: { color: C.fg, fontSize: 18, fontWeight: "700", marginBottom: 8 },
  h3: { color: C.fg, fontSize: 16, fontWeight: "700" },
  sub: { color: C.muted, fontSize: 13, marginTop: 2 },
  tabs: { flexDirection: "row", gap: 6, padding: 12 },
  tab: { flex: 1, paddingVertical: 8, borderRadius: 999, backgroundColor: C.panel, alignItems: "center" },
  tabOn: { backgroundColor: C.accent },
  tabText: { color: C.muted, fontWeight: "700" },
  tabTextOn: { color: "#fff" },
  body: { padding: 12 },
  card: { backgroundColor: C.panel, borderRadius: 16, padding: 14, borderWidth: 1, borderColor: C.line, marginBottom: 10 },
  cardOn: { borderColor: C.accent },
  risk: { fontSize: 48, fontWeight: "900" },
  kv: { flexDirection: "row", justifyContent: "space-between", gap: 10, paddingVertical: 5, borderBottomWidth: 1, borderBottomColor: C.line },
  kvV: { color: C.fg, fontSize: 13, flexShrink: 1, textAlign: "right" },
  cellRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: C.line },
  cellId: { color: C.accent2, width: 38, fontWeight: "700" },
  cellText: { color: C.fg, flex: 1, fontSize: 13 },
  cellScore: { fontWeight: "800" },
  explain: { color: C.fg, marginTop: 10, fontSize: 13, lineHeight: 19 },
  input: { backgroundColor: C.bg, color: C.fg, borderRadius: 12, borderWidth: 1, borderColor: C.line, padding: 10, marginVertical: 10 },
  row: { flexDirection: "row", gap: 8 },
  btn: { backgroundColor: C.accent, borderRadius: 10, paddingVertical: 10, paddingHorizontal: 16 },
  ghost: { backgroundColor: C.panel2 },
  btnText: { color: "#fff", fontWeight: "700" },
  footer: { color: C.muted, textAlign: "center", marginVertical: 16 },
});
