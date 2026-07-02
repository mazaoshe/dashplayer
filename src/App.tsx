import { BrowserRouter, Routes, Route } from "react-router-dom";
import { HomePage } from "@/pages/HomePage";
import { PlayerPage } from "@/pages/PlayerPage";
import { WordBookPage } from "@/pages/WordBookPage";
import { SentenceBookPage } from "@/pages/SentenceBookPage";
import "./App.css";

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/player/:videoId" element={<PlayerPage />} />
        <Route path="/wordbook" element={<WordBookPage />} />
        <Route path="/sentences" element={<SentenceBookPage />} />
      </Routes>
    </BrowserRouter>
  );
}
