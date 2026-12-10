<script lang="ts">
  type Props = {
    ranges: Record<string, string>;
    current: string;
  };

  let { ranges, current }: Props = $props();
</script>

<nav aria-label="Time range">
  <ul>
    {#each Object.entries(ranges) as [value, label] (value)}
      <li>
        <a href="?range={value}" aria-current={value === current ? "true" : undefined}>
          {label}
        </a>
      </li>
    {/each}
  </ul>
</nav>
