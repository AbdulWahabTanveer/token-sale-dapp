// SPDX-License-Identifier: MIT
pragma solidity 0.8.36;

import {Hashes} from "@openzeppelin/contracts/utils/cryptography/Hashes.sol";
import {Test} from "forge-std/Test.sol";
import {HalftideToken} from "../src/HalftideToken.sol";
import {MockUSDC} from "../src/mocks/MockUSDC.sol";
import {TokenSale} from "../src/TokenSale.sol";

/// A small sale and a four-leaf allowlist: buyers[i] may spend caps[i] in the private round.
abstract contract SaleFixture is Test {
    uint256 internal constant USDC = 1e6;
    uint256 internal constant SUPPLY = 1_000_000e18;

    address internal owner = makeAddr("owner");
    address internal stranger = makeAddr("stranger");
    address[4] internal buyers;
    uint256[4] internal keys;
    uint256[4] internal caps = [uint256(3_000e6), 3_000e6, 1_000e6, 500e6];

    HalftideToken internal token;
    MockUSDC internal usdc;
    TokenSale internal sale;

    function deploySale() internal {
        vm.warp(1_800_000_000);
        for (uint256 i; i < 4; i++) {
            (buyers[i], keys[i]) = makeAddrAndKey(string.concat("buyer", vm.toString(i)));
        }
        token = new HalftideToken(owner, SUPPLY);
        usdc = new MockUSDC();
        sale = new TokenSale(config());
    }

    function fundSale() internal {
        vm.startPrank(owner);
        token.approve(address(sale), type(uint256).max);
        sale.fund();
        vm.stopPrank();
    }

    function config() internal view returns (TokenSale.Config memory) {
        return
            TokenSale.Config({
                owner: owner,
                token: token,
                usdc: usdc,
                privateStart: uint64(block.timestamp + 1 days),
                privateEnd: uint64(block.timestamp + 4 days),
                publicStart: uint64(block.timestamp + 5 days),
                publicEnd: uint64(block.timestamp + 12 days),
                cliff: 90 days,
                vesting: 360 days,
                privatePrice: 0.08e6,
                publicPrice: 0.1e6,
                publicCap: 2_000e6,
                softCap: 4_000e6,
                hardCap: 10_000e6,
                allowlistRoot: Hashes.commutativeKeccak256(pair(0), pair(1)),
                referralPool: 500e18,
                referralBps: 300
            });
    }

    function leaf(uint256 i) internal view returns (bytes32) {
        return keccak256(bytes.concat(keccak256(abi.encode(buyers[i], caps[i]))));
    }

    function pair(uint256 i) internal view returns (bytes32) {
        return Hashes.commutativeKeccak256(leaf(i * 2), leaf(i * 2 + 1));
    }

    function proofOf(uint256 i) internal view returns (bytes32[] memory proof) {
        proof = new bytes32[](2);
        proof[0] = leaf(i ^ 1);
        proof[1] = pair(1 - i / 2);
    }
}
