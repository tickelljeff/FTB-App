import { useState } from "react";
import { ActivityIndicator, Pressable, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { useHousehold } from "@/src/household";
import { makeStyles, useTheme } from "@/src/theme";

export function JoinScreen() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { setCode } = useHousehold();
  const [input, setInput] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const run = async (fn: () => Promise<string>) => {
    setBusy(true);
    setError("");
    try {
      await setCode(await fn());
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top + 48, paddingBottom: insets.bottom + 16 }]}>
      <Text style={styles.title}>Fast Track Budget</Text>
      <Text style={styles.sub}>Share one household code between both phones to keep your spending in sync.</Text>

      <TextInput
        testID="household-name-input"
        style={[styles.input, styles.nameInput]}
        value={name}
        onChangeText={setName}
        placeholder="Household name (e.g. Smith family)"
        placeholderTextColor={colors.muted}
        maxLength={40}
      />
      <Pressable
        testID="create-household-button"
        style={styles.primary}
        disabled={busy}
        onPress={() => run(async () => (await api<{ code: string }>("/households", "POST", { name: name.trim() })).code)}
      >
        <Text style={styles.primaryText}>Start a new household</Text>
      </Pressable>

      <Text style={styles.or}>or join with a code</Text>
      <TextInput
        testID="join-code-input"
        style={styles.input}
        value={input}
        onChangeText={(t) => setInput(t.toUpperCase())}
        placeholder="e.g. AB12CD"
        placeholderTextColor={colors.muted}
        autoCapitalize="characters"
        maxLength={6}
      />
      <Pressable
        testID="join-household-button"
        style={[styles.secondary, input.trim().length < 6 && styles.disabled]}
        disabled={busy || input.trim().length < 6}
        onPress={() => run(async () => (await api<{ code: string }>(`/households/${input.trim()}`)).code)}
      >
        <Text style={styles.secondaryText}>Join household</Text>
      </Pressable>

      {busy && <ActivityIndicator style={{ marginTop: 16 }} color={colors.brandPrimary} />}
      {!!error && <Text testID="join-error" style={styles.error}>{error}</Text>}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface, paddingHorizontal: 24 },
  title: { fontSize: 32, fontWeight: "700", color: c.onSurface },
  sub: { fontSize: 15, color: c.muted, marginTop: 8, marginBottom: 32, lineHeight: 22 },
  primary: { backgroundColor: c.brandPrimary, borderRadius: 12, height: 52, alignItems: "center", justifyContent: "center" },
  primaryText: { color: c.onBrandPrimary, fontSize: 16, fontWeight: "600" },
  or: { textAlign: "center", color: c.muted, marginVertical: 24 },
  input: {
    backgroundColor: c.surfaceTertiary, borderRadius: 12, height: 52, paddingHorizontal: 16,
    fontSize: 20, letterSpacing: 4, color: c.onSurface, textAlign: "center",
  },
  nameInput: { fontSize: 16, letterSpacing: 0, textAlign: "left", marginBottom: 12 },
  secondary: {
    marginTop: 12, borderRadius: 12, height: 52, alignItems: "center", justifyContent: "center",
    borderWidth: 1, borderColor: c.borderStrong,
  },
  secondaryText: { color: c.onSurface, fontSize: 16, fontWeight: "600" },
  disabled: { opacity: 0.4 },
  error: { color: c.error, marginTop: 16, textAlign: "center" },
}));
