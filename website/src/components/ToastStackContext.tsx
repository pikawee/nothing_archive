import React, { createContext, useContext, useMemo, useState } from 'react';

interface ToastStackValue {
  supportNudgeActive: boolean;
  setSupportNudgeActive: (active: boolean) => void;
}

const ToastStackContext = createContext<ToastStackValue>({
  supportNudgeActive: false,
  setSupportNudgeActive: () => {},
});

export function ToastStackProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const [supportNudgeActive, setSupportNudgeActive] = useState(false);
  const value = useMemo(
    () => ({ supportNudgeActive, setSupportNudgeActive }),
    [supportNudgeActive],
  );
  return <ToastStackContext.Provider value={value}>{children}</ToastStackContext.Provider>;
}

export function useToastStack(): ToastStackValue {
  return useContext(ToastStackContext);
}
