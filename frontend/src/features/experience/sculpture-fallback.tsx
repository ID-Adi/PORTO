import type { CSSProperties } from "react";

export function SculptureFallback({
  variant,
  expanded,
}: {
  variant: "monogram" | "journal";
  expanded: boolean;
}) {
  return (
    <div
      className="sculpture-fallback"
      aria-hidden="true"
      data-expanded={expanded}
    >
      <div className="sculpture-orbit" />
      {[0, 1, 2].map((index) => (
        <div
          key={index}
          className="sculpture-plate"
          style={{ "--plate": index } as CSSProperties}
        >
          {index === 2 ? (
            <>
              <span className="sculpture-plate-caption">
                {variant === "monogram"
                  ? "DESIGN / ENGINEERING"
                  : "FIELD NOTES / INDEX"}
              </span>
              <span className="sculpture-wordmark">
                {variant === "monogram" ? "PAWA" : "Aa"}
              </span>
              <span className="sculpture-plate-rule" />
              <span className="sculpture-plate-foot">
                {variant === "monogram"
                  ? "FORM MEETS FUNCTION"
                  : "IDEAS, IN PROGRESS"}
                <span>↗</span>
              </span>
            </>
          ) : (
            <span className="sculpture-layer-name">
              {index === 0 ? "ENGINEERING" : "CREATIVE"}
            </span>
          )}
        </div>
      ))}
    </div>
  );
}
