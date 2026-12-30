import { pageNumber } from "@/utils/pageNumber";
import { logger } from "@/utils/logger";
import {
  ref,
  reactive,
  computed,
  onMounted,
  getCurrentScope,
  onScopeDispose,
} from "vue";
import type { ViewMode } from "@/components/StandardPage/types";
import type { FetchParams, FetchResponse } from "@/types/api";
import { sortByMultilingualField } from "@/utils/multilingualSort";

export type { FetchParams, FetchResponse };

type FetchExtraParams = Record<string, unknown>;

export interface UsePageDataOptions<T = unknown> {
  fetchFn: (
    params: FetchParams & FetchExtraParams
  ) => Promise<FetchResponse<T>>;
  defaultSort?: string;
  pageSize?: number;
  /**
   * 对这些字段启用前端多语言自然排序（兼容中/英/日/泰与数字混排）
   */
  localeSortFields?: string[];
  /** 是否自动在挂载时加载 */
  immediate?: boolean;
}

export function usePageData<T = unknown>(options: UsePageDataOptions<T>) {
  const {
    fetchFn,
    defaultSort = "-created_at",
    pageSize = 20,
    localeSortFields = ["name", "title"],
    immediate = true,
  } = options;

  // Data state
  const items = ref<T[] | null>(null);
  // Eager pages already have a pending read on their first render.
  const loading = ref(immediate);
  const loadFailed = ref(false);

  // Filter state
  const sorted = ref(defaultSort);
  const searched = ref("");
  const tags = ref<number[]>([]);
  const filtered = computed(
    () => !!searched.value.trim() || tags.value.length > 0
  );

  // Pagination
  const pagination = reactive({
    current: 1,
    count: 1,
    size: pageNumber(pageSize, 20),
    total: 0,
  });

  // View mode
  const viewMode = ref<ViewMode>("grid");

  // Computed total pages
  const totalPages = computed(() => pagination.count || 1);

  // Fetch
  let requestVersion = 0;
  let lastSuccessfulRequest = 0;
  let disposed = false;
  if (getCurrentScope())
    onScopeDispose(() => {
      disposed = true;
      requestVersion++;
      loading.value = false;
    });
  const refresh = async () => {
    if (disposed) return;
    const request = ++requestVersion;
    loading.value = true;
    loadFailed.value = false;
    try {
      const params: FetchParams = {
        sort: sorted.value,
        search: searched.value,
        page: pageNumber(pagination.current),
      };
      if (tags.value.length > 0) {
        params.tags = [...tags.value];
      }

      const response = await fetchFn(params);
      if (request !== requestVersion) return;

      const { data: rawItems, headers = {} } = response;
      if (!Array.isArray(rawItems)) throw new Error("Invalid list response");
      pagination.current = pageNumber(
        headers["x-pagination-current-page"],
        params.page
      );
      pagination.count = pageNumber(headers["x-pagination-page-count"]);
      pagination.size = pageNumber(
        headers["x-pagination-per-page"],
        pageNumber(pageSize, 20)
      );
      pagination.total = pageNumber(headers["x-pagination-total-count"], 0, 0);
      const descending = params.sort.startsWith("-");
      const sortField = descending ? params.sort.slice(1) : params.sort;

      if (localeSortFields.includes(sortField) && rawItems.length > 0) {
        items.value = sortByMultilingualField(rawItems, sortField, descending);
      } else {
        items.value = rawItems;
      }
      lastSuccessfulRequest = request;
    } catch {
      if (request !== requestVersion) return;
      logger.error("Failed to fetch page data");
      loadFailed.value = true;
      items.value = [];
    } finally {
      if (request === requestVersion) loading.value = false;
    }
  };

  // Only mutation callers opt into clamping a page made empty by removal.
  const refreshAfterRemoval = async () => {
    const pending = refresh();
    const request = requestVersion;
    await pending;
    if (
      request !== requestVersion ||
      lastSuccessfulRequest !== request ||
      items.value?.length !== 0 ||
      pagination.current <= 1
    )
      return;
    pagination.current = Math.max(
      1,
      Math.min(pagination.current - 1, pagination.count)
    );
    await refresh();
  };

  // Event handlers
  const handleSearch = (value: string) => {
    searched.value = value;
    pagination.current = 1;
    refresh();
  };

  const handleSortChange = (value: string) => {
    sorted.value = value;
    refresh();
  };

  const handlePageChange = (page: number) => {
    pagination.current = pageNumber(page);
    refresh();
  };

  const handleViewChange = (mode: ViewMode) => {
    viewMode.value = mode;
  };

  const handleTagsChange = (tagIds: number[]) => {
    tags.value = tagIds;
    pagination.current = 1;
    refresh();
  };

  // Auto-load on mount
  if (immediate) {
    onMounted(refresh);
  }

  return {
    // State
    items,
    loading,
    loadFailed,
    filtered,
    sorted,
    searched,
    tags,
    pagination,
    viewMode,
    totalPages,

    // Methods
    refresh,
    refreshAfterRemoval,
    handleSearch,
    handleSortChange,
    handlePageChange,
    handleViewChange,
    handleTagsChange,
  };
}
