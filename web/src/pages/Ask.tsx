import Agent from "../components/Agent";

export default function Ask() {
  return (
    <div className="page wrap">
      <div className="section-head">
        <div className="eyebrow" data-fade>// toli agent · gemini function calling</div>
        <h1 className="h1" data-split style={{ fontSize: "clamp(38px,6vw,76px)" }}>
          Your buying <em>agent.</em>
        </h1>
        <p className="muted" data-fade>Type or talk in English, हिन्दी, मराठी or தமிழ். Watch it work: every tool it uses shows up as a step. It never pays or joins without your approval.</p>
      </div>
      <div data-reveal>
        <Agent mode="page" />
      </div>
    </div>
  );
}
