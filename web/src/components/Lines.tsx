/** Sentences that each start a line of their own, so the thought breaks where the line does. */
export function Lines({ of }: { of: string[] }) {
  return (
    <>
      {of.map((line, i) => (
        <span key={line} className="line">
          {line}
          {i < of.length - 1 && " "}
        </span>
      ))}
    </>
  );
}
