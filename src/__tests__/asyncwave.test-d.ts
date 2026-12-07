import { describe, expectTypeOf, test } from 'vitest';

import {
  type AsyncWaveErrorContext,
  type AsyncWaveOptions,
  asyncWave,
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
});
