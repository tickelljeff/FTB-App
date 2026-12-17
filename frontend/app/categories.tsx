import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Platform, Pressable, Text, TextInput, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, CategoryRow, fetchWeek, money, mondayOf, ymd } from "@/src/api";
import { useHousehold } from "@/src/household";
import { makeStyles, useTheme } from "@/src/theme";

export default function Categories() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const qc = useQueryClient();
  const { code, setCode } = useHousehold();
  const thisWeek = ymd(mondayOf(new Date()));
  const { data } = useQuery({
    queryKey: ["week", code, thisWeek],
    queryFn: () => fetchWeek(code!, thisWeek),
  });
  const [newName, setNewName] = useState("");
  const [newBudget, setNewBudget] = useState("");
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [confirmDelId, setConfirmDelId] = useState<string | null>(null);
  const [error, setError] = useState("");

  const refresh = () => qc.invalidateQueries({ queryKey: ["week", code] });

  const saveHouseholdName = async (value: string | undefined) => {
    const v = (value ?? "").trim();
    if (value === undefined || v === (data?.household_name ?? "")) return;
    try {
      setError("");
      await api(`/households/${code}`, "PUT", { name: v });
      refresh();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const add = async () => {
    setError("");
    try {
      await api(`/households/${code}/categories`, "POST", { name: newName.trim(), budget: parseFloat(newBudget) || 0 });
      setNewName("");
      setNewBudget("");
      refresh();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const clearConfirms = () => {
    setConfirmDelId(null);
    setConfirmLeave(false);
  };

  return (
    <View style={styles.root}>
      <Pressable testID="categories-header" onPress={clearConfirms} style={[styles.header, styles.dismissArea, { flexGrow: 0, paddingTop: insets.top + 8 }]}>
        <Pressable testID="categories-back-button" style={styles.headerBtn} onPress={() => router.back()}>
          <Text style={styles.link}>Done</Text>
        </Pressable>
        <Text style={styles.title}>Categories & budget</Text>
        <View style={styles.headerBtn} />
      </Pressable>
      <KeyboardAwareScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 24 }}
        keyboardShouldPersistTaps="handled"
        bottomOffset={24}
      >
        <Pressable
          testID="categories-dismiss-area"
          style={styles.dismissArea}
          onPress={clearConfirms}
        >
        <View style={styles.weekly}>
          <Text style={styles.weeklyLabel}>Weekly Budget</Text>
          <Text testID="weekly-budget-total" style={styles.weeklyValue}>{money(data?.total_budget ?? 0)}</Text>
        </View>

        {data?.categories.map((c) => (
          <CategoryEditor
            key={c.id + c.name + c.budget}
            cat={c}
            code={code!}
            onChange={refresh}
            confirming={confirmDelId === c.id}
            setConfirming={(on) => setConfirmDelId(on ? c.id : null)}
          />
        ))}

        <Text style={styles.label}>Add category</Text>
        <View style={styles.row}>
          <TextInput
            testID="new-category-name-input"
            style={[styles.input, { flex: 1, minWidth: 0 }]}
            value={newName}
            onChangeText={setNewName}
            placeholder="Name"
            placeholderTextColor={colors.muted}
            maxLength={40}
          />
          <TextInput
            testID="new-category-budget-input"
            style={[styles.input, styles.budgetInput]}
            value={newBudget}
            onChangeText={setNewBudget}
            placeholder="$0"
            placeholderTextColor={colors.muted}
            keyboardType="decimal-pad"
          />
        </View>
        <Pressable
          testID="add-category-button"
          style={[styles.addBtn, !newName.trim() && { opacity: 0.4 }]}
          disabled={!newName.trim()}
          onPress={add}
        >
          <Text style={styles.addText}>Add category</Text>
        </Pressable>
        {!!error && <Text style={styles.error}>{error}</Text>}

        <Text style={styles.label}>Household name</Text>
        <TextInput
          key={data?.household_name ?? "loading"}
          testID="household-name-edit-input"
          style={styles.input}
          defaultValue={data?.household_name ?? ""}
          placeholder="Name this household"
          placeholderTextColor={colors.muted}
          maxLength={40}
          onFocus={clearConfirms}
          onEndEditing={(e) => saveHouseholdName(e.nativeEvent.text)}
          onBlur={(e: any) => saveHouseholdName(e?.nativeEvent?.text ?? e?.target?.value)}
        />

        <Text style={styles.label}>Household code</Text>
        <Text testID="household-code" style={styles.code}>{code}</Text>
        <Text style={styles.hint}>Enter this code on the other phone to share the same budget.</Text>
        <Pressable
          testID="leave-household-button"
          style={styles.leave}
          onPress={() => (confirmLeave ? setCode(null).then(() => router.back()) : setConfirmLeave(true))}
        >
          <Text style={{ color: colors.error, fontWeight: "600" }}>
            {confirmLeave ? "Tap again to leave this household" : "Leave household on this phone"}
          </Text>
        </Pressable>
        </Pressable>
      </KeyboardAwareScrollView>
    </View>
  );
}

function CategoryEditor({
  cat, code, onChange, confirming, setConfirming,
}: { cat: CategoryRow; code: string; onChange: () => void; confirming: boolean; setConfirming: (on: boolean) => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [name, setName] = useState(cat.name);
  const [budget, setBudget] = useState(cat.budget ? String(cat.budget) : "");
  const confirmDel = confirming;

  const save = async () => {
    const b = parseFloat(budget) || 0;
    if (!name.trim() || (name.trim() === cat.name && b === cat.budget)) {
      setName(cat.name);
      return;
    }
    await api(`/households/${code}/categories/${cat.id}`, "PUT", { name: name.trim(), budget: b });
    onChange();
  };

  const remove = async () => {
    await api(`/households/${code}/categories/${cat.id}`, "DELETE");
    onChange();
  };

  return (
    <View style={styles.cat}>
      <View style={styles.row}>
        <TextInput
          testID={`category-name-input-${cat.name}`}
          style={[styles.input, { flex: 1, minWidth: 0 }]}
          value={name}
          onChangeText={setName}
          onBlur={save}
          onFocus={() => setConfirming(false)}
          onSubmitEditing={save}
          maxLength={40}
        />
        <TextInput
          testID={`category-budget-input-${cat.name}`}
          style={[styles.input, styles.budgetInput]}
          value={budget}
          onChangeText={setBudget}
          onBlur={save}
          onFocus={() => setConfirming(false)}
          onSubmitEditing={save}
          placeholder="$0"
          placeholderTextColor={colors.muted}
          keyboardType="decimal-pad"
        />
        <Pressable
          testID={`delete-category-${cat.name}`}
          style={styles.del}
          onPress={() => (confirmDel ? remove() : setConfirming(true))}
        >
          <Text style={{ color: confirmDel ? colors.error : colors.muted, fontWeight: "600" }}>{confirmDel ? "Sure?" : "✕"}</Text>
        </Pressable>
      </View>
      {confirmDel && <Text style={styles.warn}>{"Deleting also removes this category's spends. Tap \"Sure?\" to confirm."}</Text>}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  dismissArea: { flexGrow: 1, ...(Platform.OS === "web" ? ({ cursor: "auto" } as object) : {}) },
  header: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    paddingHorizontal: 8, paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: c.divider,
  },
  headerBtn: { minWidth: 64, height: 44, justifyContent: "center", paddingHorizontal: 8 },
  link: { color: c.info, fontSize: 16, fontWeight: "600" },
  title: { fontSize: 17, fontWeight: "700", color: c.onSurface },
  weekly: { backgroundColor: c.surfaceSecondary, borderRadius: 12, padding: 16, marginBottom: 16, borderWidth: 1, borderColor: c.border },
  weeklyLabel: { color: c.muted, fontSize: 13 },
  weeklyValue: { color: c.onSurface, fontSize: 28, fontWeight: "700", marginTop: 4 },
  cat: { marginBottom: 10 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  input: { backgroundColor: c.surfaceTertiary, borderRadius: 10, height: 48, paddingHorizontal: 12, fontSize: 16, color: c.onSurface },
  budgetInput: { width: 100, textAlign: "right" },
  del: { minWidth: 48, height: 48, alignItems: "center", justifyContent: "center" },
  warn: { color: c.error, fontSize: 13, marginTop: 4 },
  label: { fontSize: 13, fontWeight: "700", color: c.muted, marginTop: 24, marginBottom: 8, textTransform: "uppercase" },
  addBtn: { marginTop: 10, height: 48, borderRadius: 12, borderWidth: 1, borderColor: c.borderStrong, alignItems: "center", justifyContent: "center" },
  addText: { color: c.onSurface, fontWeight: "600", fontSize: 16 },
  error: { color: c.error, marginTop: 8 },
  code: { fontSize: 28, fontWeight: "700", letterSpacing: 4, color: c.onSurface },
  hint: { color: c.muted, marginTop: 4 },
  leave: { marginTop: 24, height: 48, justifyContent: "center" },
}));
