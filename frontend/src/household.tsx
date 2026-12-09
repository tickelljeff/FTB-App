import { createContext, ReactNode, useContext, useEffect, useState } from "react";

import { storage } from "@/src/utils/storage";

const KEY = "household_code";

type Ctx = { code: string | null; ready: boolean; setCode: (c: string | null) => Promise<void> };
const HouseholdContext = createContext<Ctx>({ code: null, ready: false, setCode: async () => {} });

export function HouseholdProvider({ children }: { children: ReactNode }) {
  const [code, setCodeState] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    storage.getItem(KEY, null as string | null).then((c) => {
      setCodeState(c);
      setReady(true);
    });
  }, []);

  const setCode = async (c: string | null) => {
    if (c) await storage.setItem(KEY, c);
    else await storage.removeItem(KEY);
    setCodeState(c);
  };

  return <HouseholdContext.Provider value={{ code, ready, setCode }}>{children}</HouseholdContext.Provider>;
}

export const useHousehold = () => useContext(HouseholdContext);
