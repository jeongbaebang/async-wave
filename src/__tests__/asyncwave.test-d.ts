import { describe, expectTypeOf, test } from 'vitest';

import {
  type AsyncWaveErrorContext,
  type AsyncWaveOptions,
  asyncWave,
  type OnAbort,
} from '../index';

describe('asyncWave 타입 추론', () => {
  test('빈 튜플은 Promise<undefined>로 추론한다', () => {
    const result = asyncWave([]);
    expectTypeOf(result).toEqualTypeOf<Promise<undefined>>();
  });

  test('원시값, Promise, 동기 함수, 비동기 함수 초기값의 타입을 풀어낸다', () => {
    const p1 = asyncWave([10]);
    expectTypeOf(p1).toEqualTypeOf<Promise<number>>();

    const p2 = asyncWave([Promise.resolve('hello')]);
    expectTypeOf(p2).toEqualTypeOf<Promise<string>>();

    const getBool = () => true;
    const p3 = asyncWave([getBool]);
    expectTypeOf(p3).toEqualTypeOf<Promise<boolean>>();

    const p4 = asyncWave([async () => ({ id: 1, name: 'alice' })]);
    expectTypeOf(p4).toEqualTypeOf<Promise<{ id: number; name: string }>>();
  });

  test('다단계 체인의 입출력과 생명주기 훅 타입을 자동으로 추론한다', () => {
    const result = asyncWave(
      [
        10,
        (n) => {
          expectTypeOf(n).toEqualTypeOf<number>();
          return `${n}`;
        },
        async (s) => {
          expectTypeOf(s).toEqualTypeOf<string>();
          return s.length > 0;
        },
        (ok) => {
          expectTypeOf(ok).toEqualTypeOf<boolean>();
          return { ok };
        },
      ],
      {
        onSuccess: (data) => {
          expectTypeOf(data).toEqualTypeOf<{ ok: boolean }>();
        },
        onSettled: (data, error) => {
          expectTypeOf(data).toEqualTypeOf<{ ok: boolean } | undefined>();
          expectTypeOf(error).toEqualTypeOf<unknown>();
        },
      },
    );

    expectTypeOf(result).toEqualTypeOf<Promise<{ ok: boolean }>>();
  });

  test('onError가 복구 값을 반환하면 반환 유니온 타입에 반영한다', () => {
    const controller = new AbortController();
    const recovered = asyncWave([10, (n) => n + 1], {
      signal: controller.signal,
      timeout: 5000,
      onError: (_error, context) => {
        expectTypeOf(context).toEqualTypeOf<AsyncWaveErrorContext>();
        expectTypeOf(context.stepName).toEqualTypeOf<string | undefined>();
        return 'fallback';
      },
    });

    expectTypeOf(recovered).toEqualTypeOf<Promise<number | string>>();
  });

  test('onError를 생략하면 undefined 없이 Promise<R>만 반환한다', () => {
    const result = asyncWave([10, (n) => n + 1], {
      onBefore: () => {},
      onSuccess: () => {},
      onSettled: () => {},
    });

    expectTypeOf(result).toEqualTypeOf<Promise<number>>();
  });

  test('동적 작업 배열에는 명시적 제네릭 폴백을 지원한다', () => {
    const tasks: unknown[] = [10, (n: number) => n + 1];
    const r1 = asyncWave<number>(tasks);
    expectTypeOf(r1).toEqualTypeOf<Promise<number>>();

    const r2 = asyncWave<number, string>(tasks, {
      onError: () => 'fallback',
    });
    expectTypeOf(r2).toEqualTypeOf<Promise<number | string>>();

    const opts: AsyncWaveOptions<number, string> = {
      onSuccess: (v) => {
        expectTypeOf(v).toEqualTypeOf<number>();
      },
    };
    expectTypeOf(opts).not.toBeNever();
  });

  test('단계 간 입출력 타입이 맞지 않으면 컴파일 에러가 난다', () => {
    // @ts-expect-error number 반환값을 (s: string) => number 함수에 넘길 수 없다
    asyncWave([10, (s: string) => s.length]);
  });

  test('외부 변수로 분리한 AsyncWaveOptions를 전달해도 단계별 타입 추론이 유지된다', () => {
    const controller = new AbortController();
    const options: AsyncWaveOptions<number, 'fallback'> = {
      signal: controller.signal,
      timeout: 1000,
      onSuccess: (n) => {
        expectTypeOf(n).toEqualTypeOf<number>();
      },
      onError: () => 'fallback',
    };

    const result = asyncWave(
      [
        '42',
        (s) => {
          expectTypeOf(s).toEqualTypeOf<string>();
          return Number(s);
        },
      ],
      options,
    );

    expectTypeOf(result).toEqualTypeOf<Promise<number | 'fallback'>>();
  });

  test('인라인 옵션에서 onSuccess 파라미터 타입을 명시해도 단계별 타입 추론이 유지된다', () => {
    const result = asyncWave(
      [
        '42',
        (s) => {
          expectTypeOf(s).toEqualTypeOf<string>();
          return Number(s);
        },
      ],
      {
        onSuccess: (_n: number) => {},
      },
    );

    expectTypeOf(result).toEqualTypeOf<Promise<number>>();
  });

  test('외부 옵션 타입이 파이프라인 결과와 다르면 컴파일 에러가 난다', () => {
    const wrongOptions: AsyncWaveOptions<boolean, 'fallback'> = {
      onSuccess: (_b) => {},
    };

    // @ts-expect-error number 결과 파이프라인에 AsyncWaveOptions<boolean, 'fallback'>을 넘길 수 없다
    asyncWave(['42', (s) => Number(s)], wrongOptions);
  });

  test('파이프라인 반환 타입이 unknown이어도 onSuccess 파라미터가 unknown으로 추론된다', () => {
    const result = asyncWave(['42', (_s): unknown => null], {
      onSuccess: (data) => {
        expectTypeOf(data).toEqualTypeOf<unknown>();
      },
    });

    expectTypeOf(result).toEqualTypeOf<Promise<unknown>>();
  });

  test('onAbort 유무에 따라 반환 타입의 undefined 포함 여부를 정확히 구분한다', () => {
    const withoutAbort = asyncWave([10, (n) => n + 1], {
      onError: () => 'fallback' as const,
    });
    expectTypeOf(withoutAbort).toEqualTypeOf<Promise<number | 'fallback'>>();

    const withAbortOnly = asyncWave([10, (n) => n + 1], {
      onAbort: (reason, context) => {
        expectTypeOf(reason).toEqualTypeOf<unknown>();
        expectTypeOf(context).toEqualTypeOf<AsyncWaveErrorContext>();
      },
    });
    expectTypeOf(withAbortOnly).toEqualTypeOf<Promise<number | undefined>>();

    const withErrorAndAbort = asyncWave([10, (n) => n + 1], {
      onError: () => 'fallback' as const,
      onAbort: () => {},
    });
    expectTypeOf(withErrorAndAbort).toEqualTypeOf<
      Promise<number | 'fallback' | undefined>
    >();

    const tasks: unknown[] = [10, (n: number) => n + 1];
    const dynamicWithoutAbort = asyncWave<number>(tasks, {});
    expectTypeOf(dynamicWithoutAbort).toEqualTypeOf<Promise<number>>();

    const dynamicWithAbort = asyncWave<number>(tasks, {
      onAbort: () => {},
    });
    expectTypeOf(dynamicWithAbort).toEqualTypeOf<Promise<number | undefined>>();

    const dynamicWithBoth = asyncWave<number, string>(tasks, {
      onError: () => 'fallback',
      onAbort: () => {},
    });
    expectTypeOf(dynamicWithBoth).toEqualTypeOf<
      Promise<number | string | undefined>
    >();

    const abortHandler: OnAbort = () => {};
    const externalOptionsWithAbort: AsyncWaveOptions<
      number,
      'fallback',
      void | Promise<void>
    > = {
      onError: () => 'fallback',
      onAbort: abortHandler,
    };
    const externalResult = asyncWave(
      [10, (n) => n + 1],
      externalOptionsWithAbort,
    );
    expectTypeOf(externalResult).toEqualTypeOf<
      Promise<number | 'fallback' | undefined>
    >();
  });
});
