import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { addDays, api, HistoryRow, money, mondayOf, parseYmd, shortDate, ymd } from "@/src/api";
import { useHousehold } from "@/src/household";
import { makeStyles, useTheme } from "@/src/theme";

export default function History() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { code } = useHousehold();
  const current = ymd(mondayOf(new Date()));
  const { data, isLoading, isError, refetch, isRefetching } = useQuery({
    queryKey: ["history", code, current],
    queryFn: () => api<HistoryRow[]>(`/households/${code}/history?current=${current}&weeks=12`),
  });

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <Pressable testID="history-back-button" style={styles.headerBtn} onPress={() => router.back()}>
          <Text style={styles.link}>Done</Text>
        </Pressable>
        <Text style={styles.title}>Past weeks</Text>
        <View style={styles.headerBtn} />
      </View>
      {isLoading ? (
        <ActivityIndicator style={{ marginTop: 32 }} color={colors.brandPrimary} />
      ) : isError ? (
        <Pressable testID="history-retry-button" onPress={() => refetch()} style={{ padding: 24 }}>
          <Text style={{ color: colors.error, textAlign: "center" }}>{"Couldn't load. Tap to retry."}</Text>
        </Pressable>
      ) : (
        <FlatList
          data={data}
          keyExtractor={(w) => w.start}
          contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 24 }}
          refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} />}
          ListHeaderComponent={<Text style={styles.hint}>Each week shows the budget saved at the time. Weeks with no saved budget show $0.</Text>}
          renderItem={({ item }) => (
            <View testID={`history-row-${item.start}`} style={styles.row}>
              <View style={{ flex: 1 }}>
                <Text style={styles.week}>
                  {shortDate(parseYmd(item.start))} – {shortDate(addDays(parseYmd(item.start), 6))}
                </Text>
                <Text style={styles.meta}>Spent {money(item.spent)} of {money(item.budget)}</Text>
              </View>
              <View style={{ alignItems: "flex-end" }}>
                <Text style={styles.meta}>Left</Text>
                <Text
                  testID={`history-left-${item.start}`}
                  style={[styles.left, { color: item.left < 0 ? colors.error : colors.success }]}
                >
                  {money(item.left)}
                </Text>
              </View>
            </View>
          )}
        />
      )}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  header: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    paddingHorizontal: 8, paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: c.divider,
  },
  headerBtn: { minWidth: 64, height: 44, justifyContent: "center", paddingHorizontal: 8 },
  link: { color: c.info, fontSize: 16, fontWeight: "600" },
  title: { fontSize: 17, fontWeight: "700", color: c.onSurface },
  hint: { color: c.muted, fontSize: 13, marginBottom: 8 },
  row: { flexDirection: "row", alignItems: "center", paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: c.divider },
  week: { fontSize: 16, fontWeight: "600", color: c.onSurface },
  meta: { fontSize: 13, color: c.muted, marginTop: 2 },
  left: { fontSize: 18, fontWeight: "700" },
}));
