import { Connection } from "../ui/WindowTools";
import "@fontsource/dela-gothic-one/latin-400.css";
import type { ReactNode } from "react";
import "@fontsource/dela-gothic-one/cyrillic-400.css";
import "@fontsource/oswald/cyrillic-700.css";
import "@fontsource/oswald/latin-700.css";
import "@fontsource/inter/cyrillic-400.css";
import "@fontsource/inter/cyrillic-700.css";
import "@fontsource/inter/latin-400.css";
import "@fontsource/jetbrains-mono/cyrillic-700.css";
import "@fontsource/jetbrains-mono/latin-700.css";
import "@fontsource/pt-serif/cyrillic-400.css";
import "@fontsource/pt-serif/cyrillic-700.css";
import "./style.css";
export const metadata = {
  title: "Доска объявлений ФВТ",
  description: "Студенческая барахолка, вакансии и розыск ФВТ",
};
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="ru">
      <body>
        {children}
        <Connection />
      </body>
    </html>
  );
}
