import { ChevronRight } from "lucide-react";
import { Ribbon } from "./Ribbon";

export default function Welcome({
  model,
  studio,
}: {
  model: () => void;
  studio?: () => void;
}) {
  return (
    <section className="welcome">
      <h1>小回</h1>
      <p>用你的语气，回微信。</p>
      <div className="welcome-buttons">
        <button className="primary" onClick={model}>
          选择服务商
        </button>
        {studio && (
          <button className="text-link" onClick={studio}>
            体验声音工作室
            <ChevronRight />
          </button>
        )}
      </div>
      <Ribbon />
    </section>
  );
}
