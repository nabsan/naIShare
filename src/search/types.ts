export interface SearchResultItem {
  notePath: string;
  title: string;
  score: number;
  snippet: string;
  headingPath: string;
  tags: string[];
  matchSource: "keyword" | "semantic" | "hybrid";
  debug: {
    lexicalScore: number;
    semanticScore: number | null;
    pathMatchCount: number;
    titleMatchCount: number;
    tagMatchCount: number;
  };
}
