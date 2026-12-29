import donki from "./fixtures/donki.json";
import familyMart from "./fixtures/family-mart.json";
import matsumotoKiyoshi from "./fixtures/matsumoto-kiyoshi.json";
import izakaya from "./fixtures/restaurant-izakaya.json";
import sevenEleven from "./fixtures/seven-eleven.json";
import type { OcrProvider } from "./provider";
import type { OcrResult } from "./types";

const FIXTURES: Record<string, OcrResult> = {
  "seven-eleven": sevenEleven,
  "family-mart": familyMart,
  "matsumoto-kiyoshi": matsumotoKiyoshi,
  "restaurant-izakaya": izakaya,
  donki,
};

export const DEFAULT_MOCK_FIXTURE = "seven-eleven";
export const MOCK_FIXTURE_NAMES = Object.keys(FIXTURES);

export class MockOcrProvider implements OcrProvider {
  private readonly fixture: string;

  constructor(fixture?: string | null) {
    this.fixture = fixture && Object.hasOwn(FIXTURES, fixture) ? fixture : DEFAULT_MOCK_FIXTURE;
  }

  async recognize(): Promise<OcrResult> {
    return FIXTURES[this.fixture];
  }
}
