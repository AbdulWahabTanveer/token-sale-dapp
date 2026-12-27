// SPDX-License-Identifier: MIT
pragma solidity 0.8.36;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";

/// @title Halftide token: fixed supply, no owner, no mint after deployment.
contract HalftideToken is ERC20, ERC20Permit {
    constructor(address holder, uint256 supply) ERC20("Halftide", "HTD") ERC20Permit("Halftide") {
        _mint(holder, supply);
    }
}
