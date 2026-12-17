import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Linking, Pressable, RefreshControl, ScrollView, Share, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { addDays, api, fetchWeek, money, mondayOf, parseYmd, shortDate, statusOf, WeekData, ymd } from "@/src/api";
import { useHousehold } from "@/src/household";
import { JoinScreen } from "@/src/join-screen";
import { makeStyles, useTheme } from "@/src/theme";
import { storage } from "@/src/utils/storage";

const BANNER_KEY = "monday_banner_dismissed";

export default function Index() {
  const { code, ready } = useHousehold();
  const { colors } = useTheme();
  if (!ready)
    return (
      <View style={{ flex: 1, justifyContent: "center", backgroundColor: colors.surface }}>
        <ActivityIndicator color={colors.brandPrimary} />
      </View>
    );
  return code ? <Dashboard code={code} /> : <JoinScreen />;
}

function Dashboard({ code }: { code: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const qc = useQueryClient();
  const [start, setStart] = useState(() => ymd(mondayOf(new Date())));
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const isThisWeek = start === ymd(mondayOf(new Date()));

  const { data, isLoading, isError, refetch, isRefetching } = useQuery({
    queryKey: ["week", code, start],
    queryFn: () => fetchWeek(code, start),
    refetchInterval: 15000,
  });

  // Monday banner: last week's leftover + amount to transfer, dismissible once per week
  const thisMonday = ymd(mondayOf(new Date()));
  const lastMonday = ymd(addDays(mondayOf(new Date()), -7));
  const isMonday = new Date().getDay() === 1;
  const [dismissed, setDismissed] = useState<string | null>(thisMonday);
  useEffect(() => {
    storage.getItem(BANNER_KEY, "").then((v) => setDismissed(v ?? ""));
  }, []);
  const showBanner = isMonday && isThisWeek && dismissed !== thisMonday;
  const { data: lastWeek } = useQuery({
    queryKey: ["week", code, lastMonday],
    queryFn: () => fetchWeek(code, lastMonday),
    enabled: showBanner,
  });
  const dismissBanner = () => {
    setDismissed(thisMonday);
    storage.setItem(BANNER_KEY, thisMonday);
  };

  const shift = (n: number) => setStart(ymd(addDays(parseYmd(start), n * 7)));
  const catName = (id: string) => data?.categories.find((c) => c.id === id)?.name ?? "";

  const deleteSpend = async (id: string) => {
    await api(`/households/${code}/spends/${id}`, "DELETE");
    setConfirmId(null);
    qc.invalidateQueries({ queryKey: ["week", code] });
  };

  const shareSummary = async (d: WeekData) => {
    const lines = [
      `Weekly spend ${shortDate(parseYmd(d.start))} – ${shortDate(parseYmd(d.end))}`,
      `Budget ${money(d.total_budget)} | Spent ${money(d.total_spent)} | Left ${money(d.remaining)}`,
      "",
      ...d.categories.map((c) => `${c.name}: ${money(c.spent)} / ${money(c.budget)}`),
    ];
    const message = lines.join("\n");
    try {
      await Share.share({ message });
    } catch (e: any) {
      // browsers without a share sheet: open the text message app instead (not when the user cancelled)
      if (e?.name !== "AbortError") Linking.openURL(`sms:?&body=${encodeURIComponent(message)}`);
    }
  };

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + 12 }]}>
        {!!data?.household_name && (
          <Text testID="household-name" style={styles.householdName} numberOfLines={1}>
            {data.household_name}
          </Text>
        )}
        <View style={styles.weekRow}>
          <Pressable testID="prev-week-button" style={styles.arrow} onPress={() => shift(-1)}>
            <Text style={styles.arrowText}>‹</Text>
          </Pressable>
          <Text testID="week-label" style={styles.weekLabel}>
            {isThisWeek ? "This week" : `${shortDate(parseYmd(start))} – ${shortDate(addDays(parseYmd(start), 6))}`}
          </Text>
          <Pressable testID="next-week-button" style={styles.arrow} onPress={() => shift(1)}>
            <Text style={styles.arrowText}>›</Text>
          </Pressable>
          <Pressable testID="open-categories-button" style={styles.settings} onPress={() => router.push("/categories")}>
            <Text style={styles.settingsText}>Edit</Text>
          </Pressable>
        </View>
        {data && (
          <View style={styles.totals}>
            <Total label="Budget" value={money(data.total_budget)} testID="total-budget" />
            <Total label="Spent" value={money(data.total_spent)} testID="total-spent" />
            <Total
              label="Remaining"
              value={money(data.remaining)}
              testID="total-remaining"
              color={data.remaining < 0 ? colors.error : colors.onSurface}
            />
          </View>
        )}
        {data && (
          <View style={styles.actions}>
            <Pressable testID="open-history-button" style={styles.action} onPress={() => router.push("/history")}>
              <Text style={styles.actionText}>History</Text>
            </Pressable>
            <Pressable testID="share-summary-button" style={styles.action} onPress={() => shareSummary(data)}>
              <Text style={styles.actionText}>Share summary</Text>
            </Pressable>
          </View>
        )}
      </View>

      {isLoading ? (
        <ActivityIndicator style={{ marginTop: 32 }} color={colors.brandPrimary} />
      ) : isError ? (
        <Pressable testID="retry-button" onPress={() => refetch()} style={{ padding: 24 }}>
          <Text style={{ color: colors.error, textAlign: "center" }}>{"Couldn't load. Tap to retry."}</Text>
        </Pressable>
      ) : (
        <ScrollView
          contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 96 }}
          refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} />}
        >
          {showBanner && lastWeek && (
            <View testID="monday-banner" style={styles.banner}>
              <Text style={styles.bannerTitle}>New week – time to transfer</Text>
              <Text testID="monday-banner-leftover" style={styles.bannerText}>
                {lastWeek.remaining >= 0
                  ? `Last week you had ${money(lastWeek.remaining)} left over.`
                  : `Last week you went ${money(-lastWeek.remaining)} over budget.`}
              </Text>
              <Text testID="monday-banner-transfer" style={styles.bannerText}>
                Transfer {money(data!.total_budget)} for this week.
              </Text>
              <Pressable testID="dismiss-banner-button" style={styles.bannerBtn} onPress={dismissBanner}>
                <Text style={styles.bannerBtnText}>Got it</Text>
              </Pressable>
            </View>
          )}
          {data!.categories.map((c) => {
            const st = statusOf(c.spent, c.budget);
            const pct = c.budget > 0 ? Math.min(c.spent / c.budget, 1) : c.spent > 0 ? 1 : 0;
            return (
              <Pressable
                key={c.id}
                testID={`category-row-${c.name}`}
                style={({ pressed }) => [styles.cat, { borderLeftColor: colors[st] }, pressed && { opacity: 0.6 }]}
                onPress={() => router.push({ pathname: "/add-spend", params: { category_id: c.id } })}
              >
                <View style={styles.catTop}>
                  <Text style={styles.catName}>{c.name}</Text>
                  <Text style={[styles.catSpent, { color: colors[st] }]} testID={`category-spent-${c.name}`}>
                    {money(c.spent)}
                    <Text style={styles.catBudget}> / {money(c.budget)}</Text>
                  </Text>
                </View>
                <View style={styles.track}>
                  <View style={[styles.fill, { width: `${pct * 100}%`, backgroundColor: colors[st] }]} />
                </View>
              </Pressable>
            );
          })}

          <Text style={styles.section}>Spends this week</Text>
          {data!.spends.length === 0 && <Text style={styles.empty}>No spends yet.</Text>}
          {data!.spends.map((s) => (
            <View key={s.id} style={styles.spend} testID={`spend-row-${s.id}`}>
              <Pressable
                testID={`edit-spend-${s.id}`}
                style={{ flex: 1, flexDirection: "row", alignItems: "center" }}
                onPress={() =>
                  router.push({
                    pathname: "/add-spend",
                    params: { id: s.id, amount: String(s.amount), category_id: s.category_id, note: s.note, date: s.date, by: s.by },
                  })
                }
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.spendTitle}>{s.note || catName(s.category_id)}</Text>
                  <View style={styles.metaRow}>
                    <Text style={styles.spendMeta}>
                      {shortDate(parseYmd(s.date))}{s.note ? ` · ${catName(s.category_id)}` : ""}
                    </Text>
                    {!!s.by && <Text testID={`spend-by-${s.id}`} style={styles.byTag}>{s.by}</Text>}
                  </View>
                </View>
                <Text style={styles.spendAmt}>{money(s.amount)}</Text>
              </Pressable>
              <Pressable
                testID={`delete-spend-${s.id}`}
                style={styles.del}
                onPress={() => (confirmId === s.id ? deleteSpend(s.id) : setConfirmId(s.id))}
              >
                <Text style={[styles.delText, confirmId === s.id && { color: colors.error }]}>
                  {confirmId === s.id ? "Delete?" : "✕"}
                </Text>
              </Pressable>
            </View>
          ))}
        </ScrollView>
      )}

      <Pressable
        testID="add-spend-button"
        style={[styles.fab, { bottom: insets.bottom + 16 }]}
        onPress={() => router.push("/add-spend")}
      >
        <Text style={styles.fabText}>+ Add spend</Text>
      </Pressable>
    </View>
  );
}

function Total({ label, value, color, testID }: { label: string; value: string; color?: string; testID: string }) {
  const styles = useStyles();
  return (
    <View style={{ flex: 1 }}>
      <Text style={styles.totalLabel}>{label}</Text>
      <Text testID={testID} style={[styles.totalValue, color ? { color } : null]}>{value}</Text>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  header: { paddingHorizontal: 16, paddingBottom: 16, borderBottomWidth: 1, borderBottomColor: c.divider, backgroundColor: c.surface },
  weekRow: { flexDirection: "row", alignItems: "center" },
  householdName: { fontSize: 14, fontWeight: "700", color: c.muted, marginLeft: 12, marginBottom: 2 },
  arrow: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  arrowText: { fontSize: 28, color: c.onSurface },
  weekLabel: { fontSize: 18, fontWeight: "700", color: c.onSurface, minWidth: 130, textAlign: "center" },
  settings: { marginLeft: "auto", height: 44, paddingHorizontal: 12, justifyContent: "center" },
  settingsText: { fontSize: 16, color: c.info, fontWeight: "600" },
  totals: { flexDirection: "row", marginTop: 12 },
  totalLabel: { fontSize: 13, color: c.muted },
  totalValue: { fontSize: 20, fontWeight: "700", color: c.onSurface, marginTop: 2 },
  cat: {
    backgroundColor: c.surfaceSecondary, borderRadius: 10, padding: 14, marginBottom: 10,
    borderLeftWidth: 6, borderWidth: 1, borderColor: c.border,
  },
  catTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  catName: { fontSize: 16, fontWeight: "600", color: c.onSurface, flexShrink: 1 },
  catSpent: { fontSize: 16, fontWeight: "700" },
  catBudget: { fontSize: 14, fontWeight: "400", color: c.muted },
  track: { height: 6, backgroundColor: c.surfaceTertiary, borderRadius: 3, marginTop: 10, overflow: "hidden" },
  fill: { height: 6, borderRadius: 3 },
  banner: { backgroundColor: c.surfaceInverse, borderRadius: 12, padding: 16, marginBottom: 12 },
  bannerTitle: { color: c.onSurfaceInverse, fontSize: 16, fontWeight: "700", marginBottom: 4 },
  bannerText: { color: c.onSurfaceInverse, fontSize: 15, marginTop: 2 },
  bannerBtn: { alignSelf: "flex-start", marginTop: 10, height: 44, justifyContent: "center", paddingHorizontal: 16, borderRadius: 10, backgroundColor: c.success },
  bannerBtnText: { color: c.onSuccess, fontWeight: "700" },
  section: { fontSize: 14, fontWeight: "700", color: c.muted, marginTop: 16, marginBottom: 8, textTransform: "uppercase" },
  empty: { color: c.muted },
  spend: { flexDirection: "row", alignItems: "center", paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: c.divider },
  spendTitle: { fontSize: 15, color: c.onSurface },
  spendMeta: { fontSize: 13, color: c.muted },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 2 },
  byTag: {
    fontSize: 11, color: c.onBrandTertiary, backgroundColor: c.brandTertiary,
    paddingHorizontal: 6, paddingVertical: 1, borderRadius: 6, overflow: "hidden",
  },
  actions: { flexDirection: "row", gap: 8, marginTop: 12 },
  action: {
    flex: 1, height: 44, borderRadius: 10, borderWidth: 1, borderColor: c.border,
    alignItems: "center", justifyContent: "center",
  },
  actionText: { color: c.onSurface, fontWeight: "600", fontSize: 14 },
  spendAmt: { fontSize: 15, fontWeight: "600", color: c.onSurface },
  del: { minWidth: 44, height: 44, alignItems: "center", justifyContent: "center", marginLeft: 4 },
  delText: { color: c.muted, fontSize: 14, fontWeight: "600" },
  fab: {
    position: "absolute", left: 16, right: 16, height: 54, borderRadius: 14,
    backgroundColor: c.brandPrimary, alignItems: "center", justifyContent: "center",
  },
  fabText: { color: c.onBrandPrimary, fontSize: 17, fontWeight: "700" },
}));
