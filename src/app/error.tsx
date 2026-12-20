"use client";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <div className="window pad" role="alert">
      Не удалось загрузить страницу. <button onClick={reset}>Повторить</button>{" "}
      <a href="/">На доску</a>
    </div>
  );
}
