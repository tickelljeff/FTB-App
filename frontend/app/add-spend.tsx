import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Platform, Pressable, Text, TextInput, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { addDays, api, fetchWeek, mondayOf, parseYmd, shortDate, ymd } from "@/src/api";
import { useHousehold } from "@/src/household";
import { makeStyles, useTheme } from "@/src/theme";
import { storage } from "@/src/utils/storage";

const NAME_KEY = "my_name";

type EditParams = { id?: string; amount?: string; category_id?: string; note?: string; date?: string; by?: string };

export default function AddSpend() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const qc = useQueryClient();
  const { code } = useHousehold();
  const thisWeek = ymd(mondayOf(new Date()));
  const { data } = useQuery({
    queryKey: ["week", code, thisWeek],
    queryFn: () => fetchWeek(code!, thisWeek),
  });

  const p = useLocalSearchParams<EditParams>();
  const editing = !!p.id;
  const today = ymd(new Date());
  const [amount, setAmount] = useState(p.amount ?? "");
  const [note, setNote] = useState(p.note ?? "");
  const [by, setBy] = useState(p.by ?? "");
  const [catId, setCatId] = useState<string | null>(p.category_id ?? null);
  const [day, setDay] = useState(p.date ?? today);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // new spends default "Entered by" to the name last used on this phone
  useEffect(() => {
    if (!editing) storage.getItem(NAME_KEY, "").then((n) => setBy((prev) => prev || (n ?? "")));
  }, [editing]);

  const value = parseFloat(amount.replace(",", "."));
  const valid = value > 0 && !!catId;

  const save = async () => {
    setBusy(true);
    setError("");
    try {
      const body = { category_id: catId, amount: value, note, by, date: day };
      if (editing) await api(`/households/${code}/spends/${p.id}`, "PUT", body);
      else await api(`/households/${code}/spends`, "POST", body);
      if (by.trim()) storage.setItem(NAME_KEY, by.trim());
      qc.invalidateQueries({ queryKey: ["week", code] });
      qc.invalidateQueries({ queryKey: ["history", code] });
      router.back();
    } catch (e: any) {
      setError(e.message);
      setBusy(false);
    }
  };

  // days of the spend's week (Monday..Sunday), never later than today
  const monday = mondayOf(parseYmd(p.date ?? today));
  const days = [0, 1, 2, 3, 4, 5, 6].map((i) => ymd(addDays(monday, i))).filter((d) => d <= today);

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <Pressable testID="cancel-spend-button" style={styles.headerBtn} onPress={() => router.back()}>
          <Text style={styles.link}>Cancel</Text>
        </Pressable>
        <Text style={styles.title}>{editing ? "Edit spend" : "Add spend"}</Text>
        <View style={styles.headerBtn} />
      </View>
      <KeyboardAwareScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 24 }}
        keyboardShouldPersistTaps="handled"
        bottomOffset={24}
      >
        <Text style={styles.label}>Amount</Text>
        <View style={styles.amountRow}>
          <Text style={styles.dollar}>$</Text>
          <TextInput
            testID="spend-amount-input"
            style={styles.amount}
            value={amount}
            onChangeText={setAmount}
            placeholder="0.00"
            placeholderTextColor={colors.muted}
            keyboardType="decimal-pad"
            autoFocus={!editing}
          />
        </View>

        <Text style={styles.label}>Category</Text>
        <View style={styles.wrap}>
          {data?.categories.map((c) => (
            <Pressable
              key={c.id}
              testID={`spend-category-${c.name}`}
              style={[styles.chip, catId === c.id && styles.chipOn]}
              onPress={() => setCatId(c.id)}
            >
              <Text style={[styles.chipText, catId === c.id && styles.chipTextOn]}>{c.name}</Text>
            </Pressable>
          ))}
        </View>

        <Text style={styles.label}>Day</Text>
        <View style={styles.wrap}>
          {days.map((d) => (
            <Pressable
              key={d}
              testID={`spend-day-${d}`}
              style={[styles.chip, day === d && styles.chipOn]}
              onPress={() => setDay(d)}
            >
              <Text style={[styles.chipText, day === d && styles.chipTextOn]}>
                {d === today ? "Today" : d === ymd(addDays(new Date(), -1)) ? "Yesterday" : shortDate(parseYmd(d))}
              </Text>
            </Pressable>
          ))}
        </View>

        <Text style={styles.label}>Note (optional)</Text>
        <TextInput
          testID="spend-note-input"
          style={styles.input}
          value={note}
          onChangeText={setNote}
          placeholder="e.g. Woolworths"
          placeholderTextColor={colors.muted}
          maxLength={100}
        />

        <Text style={styles.label}>Entered by</Text>
        <TextInput
          testID="spend-by-input"
          style={styles.input}
          value={by}
          onChangeText={setBy}
          placeholder="Your name"
          placeholderTextColor={colors.muted}
          maxLength={20}
        />

        {!!error && <Text testID="spend-error" style={styles.error}>{error}</Text>}

        <Pressable
          testID="save-spend-button"
          style={[styles.save, (!valid || busy) && { opacity: 0.4 }]}
          disabled={!valid || busy}
          onPress={save}
        >
          <Text style={styles.saveText}>{busy ? "Saving..." : editing ? "Save changes" : "Save spend"}</Text>
        </Pressable>
      </KeyboardAwareScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface, overflow: "hidden" },
  header: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    paddingHorizontal: 8, paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: c.divider,
  },
  headerBtn: { minWidth: 72, height: 44, justifyContent: "center", paddingHorizontal: 8 },
  link: { color: c.info, fontSize: 16 },
  title: { fontSize: 17, fontWeight: "700", color: c.onSurface },
  label: { fontSize: 13, fontWeight: "700", color: c.muted, marginTop: 20, marginBottom: 8, textTransform: "uppercase" },
  amountRow: { flexDirection: "row", alignItems: "center", backgroundColor: c.surfaceTertiary, borderRadius: 12, paddingHorizontal: 16, overflow: "hidden" },
  dollar: { fontSize: 28, color: c.muted, marginRight: 4 },
  amount: { flex: 1, minWidth: 0, width: "100%", fontSize: 32, fontWeight: "700", color: c.onSurface, height: 64, ...(Platform.OS === "web" ? ({ outlineStyle: "none" } as object) : {}) },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    height: 40, paddingHorizontal: 14, borderRadius: 20, justifyContent: "center",
    backgroundColor: c.surfaceTertiary, borderWidth: 1, borderColor: c.border,
  },
  chipOn: { backgroundColor: c.brandPrimary, borderColor: c.brandPrimary },
  chipText: { color: c.onSurfaceTertiary, fontSize: 15 },
  chipTextOn: { color: c.onBrandPrimary },
  input: { backgroundColor: c.surfaceTertiary, borderRadius: 12, height: 48, paddingHorizontal: 16, fontSize: 16, color: c.onSurface },
  error: { color: c.error, marginTop: 12 },
  save: { marginTop: 28, height: 54, borderRadius: 14, backgroundColor: c.brandPrimary, alignItems: "center", justifyContent: "center" },
  saveText: { color: c.onBrandPrimary, fontSize: 17, fontWeight: "700" },
}));
